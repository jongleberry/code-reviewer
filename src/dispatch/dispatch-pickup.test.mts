import { describe, expect, it } from 'vitest'

import type { QueueEntry } from '../review/index.mts'
import { RUN_EXIT, type RunLine } from '../run/output.mts'
import { entry, fakeIo, request, runResult, waitResult } from './dispatch-fake-io.mts'
import { dispatchRound } from './dispatch.mts'
import { PICKUP_INTERVAL_MS, PICKUP_WINDOW_MS } from './pickup.mts'

const WAIT = { mode: 'wait', jobs: 3 } as const
const settle = () => new Promise((resolve) => setImmediate(resolve))

/**
 * A round that `wait` started with `first`, whose runs end only when the test ends them. `queue` is
 * what GitHub shows now: the test edits it as labels change.
 */
function round(
  options: Parameters<typeof fakeIo>[0] & { first?: number[] } = {},
  mode: Parameters<typeof dispatchRound>[0] = WAIT,
) {
  const first = options.first ?? [1]
  const fake = fakeIo({
    wait: waitResult({ requests: first.map((pr) => request(pr)) }),
    ...options,
  })
  const queue: QueueEntry[] = first.map((pr) => entry(pr))
  const runs = new Map<number, (line?: Partial<RunLine>) => Promise<void>>()
  let clock = 0
  fake.io.now = () => new Date(Date.parse('2026-12-19T01:00:00.000Z') + clock)
  fake.io.queue.mockImplementation(async () => [...queue])
  fake.io.run.mockImplementation((req) => {
    fake.calls.push(req)
    return new Promise<RunLine>((resolve) => {
      runs.set(req.pr, async (line = {}) => {
        runs.delete(req.pr)
        // The claim took the request label off; a run that did not post may have it back on.
        if ((line.exitCode ?? 0) === RUN_EXIT.posted)
          for (let at = queue.length - 1; at >= 0; at--)
            if (queue[at]!.pr === req.pr) queue.splice(at, 1)
        resolve(runResult(line.exitCode ?? 0, { pr: req.pr, ...line }))
        await settle()
      })
    })
  })
  const status = dispatchRound(mode, fake.io)
  return {
    ...fake,
    queue,
    status,
    end: (pr: number, line?: Partial<RunLine>) => runs.get(pr)!(line),
    going: () => [...runs.keys()].toSorted((a, b) => a - b),
    pass: async (ms = PICKUP_INTERVAL_MS) => {
      clock += ms
      fake.tick()
      await settle()
    },
  }
}

describe('requests labelled during a round', () => {
  it('starts them at the next interval while slots are free, up to --jobs', async () => {
    const run = round()
    await settle()
    expect(run.going()).toEqual([1])
    expect(run.io.queue).toHaveBeenCalledTimes(1)
    run.queue.push(entry(2), entry(3), entry(4))
    await run.pass()
    expect(run.io.sleep).toHaveBeenCalledWith(PICKUP_INTERVAL_MS, expect.anything())
    expect(run.going()).toEqual([1, 2, 3])
    // Every slot is taken: nothing is read until a run ends.
    await run.pass()
    expect(run.io.queue).toHaveBeenCalledTimes(2)
    await run.end(2)
    expect(run.going()).toEqual([1, 3, 4])
    for (const pr of [1, 3, 4]) await run.end(pr)
    await expect(run.status).resolves.toMatchObject({ ran: 4, posted: 4, attention: [] })
    expect(run.timers.size).toBe(0)
  })

  it('runs again a pull request requested again after its review posted, one run at a time', async () => {
    const run = round({ first: [1, 2] })
    await settle()
    await run.end(1, { attention: ['a notify flag'] })
    await run.pass()
    expect(run.going()).toEqual([2])
    run.queue.push(entry(1))
    await run.pass()
    expect(run.going()).toEqual([1, 2])
    // Requested once more while that run is going: it waits for the run to end.
    run.queue.push(entry(1))
    await run.pass()
    expect(run.calls.map((call) => call.pr)).toEqual([1, 2, 1])
    await run.end(1, { exitCode: RUN_EXIT.held, reason: 'a rule matched' })
    await run.end(2)
    const status = await run.status
    expect(status).toMatchObject({ ran: 3, posted: 2, skipped: [], problems: [] })
    expect(status.attention.map(({ kind, pr }) => [kind, pr])).toEqual([
      ['flagged', 1],
      ['held', 1],
    ])
    expect(new Set(status.attention.map((item) => item.outbox)).size).toBe(2)
    expect(run.outbox.size).toBe(3)
  })

  it('takes a pull request again when its retry posted', async () => {
    const run = round({ first: [1, 2] })
    await settle()
    await run.end(1, { exitCode: RUN_EXIT.failed, reason: 'head kept moving' })
    await run.end(1)
    run.queue.push(entry(1))
    await run.pass()
    expect(run.calls.map((call) => call.pr)).toEqual([1, 2, 1, 1])
    await run.end(1)
    await run.end(2)
    await run.status
  })

  it('does not take a pull request again from a read that began before its run ended', async () => {
    const run = round({ first: [1, 2] })
    await settle()
    let answer!: (entries: QueueEntry[]) => void
    run.io.queue.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await run.pass()
    await run.end(1)
    // The read saw the request that the run which just ended had answered.
    answer([entry(1)])
    await settle()
    expect(run.going()).toEqual([2])
    expect(run.calls.map((call) => call.pr)).toEqual([1, 2])
    // A request in a read that begins now is new.
    run.queue.push(entry(1))
    await run.pass()
    expect(run.going()).toEqual([1, 2])
    await run.end(1)
    await run.end(2)
    await expect(run.status).resolves.toMatchObject({ ran: 3, posted: 3 })
  })

  it.each([
    ['failed and put its label back', { exitCode: RUN_EXIT.failed, reason: 'head kept moving' }],
    ['was declined', { exitCode: RUN_EXIT.noop, reason: 'rebase needed' }],
    ['was held', { exitCode: RUN_EXIT.held, reason: 'held' }],
  ])('does not run again a pull request that %s', async (_name, line) => {
    const run = round({ first: [1, 2] })
    await settle()
    await run.end(1, line)
    // A failed run is retried once, which is the same attempt at the request.
    if (line.exitCode === RUN_EXIT.failed) await run.end(1, line)
    await run.pass()
    expect(run.going()).toEqual([2])
    const calls = run.calls.filter((call) => call.pr === 1).length
    expect(calls).toBe(line.exitCode === RUN_EXIT.failed ? 2 : 1)
    await run.end(2)
    await run.status
  })

  it('leaves alone one that is parked and not yet due, in progress, or held', async () => {
    const run = round({ waiting: ['acme/widgets#2'] }, { mode: 'start', jobs: 5 })
    await settle()
    run.queue.push(
      entry(2),
      entry(3, { state: 'in-progress' }),
      entry(4, { state: 'held' }),
      entry(5, { state: 'in-progress' }),
      entry(5),
    )
    await run.pass()
    expect(run.going()).toEqual([1])
    await run.end(1)
    await expect(run.status).resolves.toMatchObject({ ran: 1 })
  })

  it('keeps the hold mode of a parked request whose record is due', async () => {
    const run = round({ parked: ['acme/widgets#2'] })
    await settle()
    run.queue.push(entry(2))
    await run.pass()
    expect(run.calls.at(-1)).toMatchObject({ pr: 2, post: 'hold' })
    await run.end(1)
    await run.end(2)
    await run.status
  })

  it('runs a stack member added mid-round after the one running below it', async () => {
    const stack = (position: number) => ({ stack: { root: 1, position, size: 3 } })
    const run = round()
    run.queue.splice(0, 1, entry(1, stack(0)))
    await settle()
    run.queue.splice(0, 1, entry(1, { state: 'in-progress', ...stack(0) }))
    run.queue.push(entry(3, stack(2)), entry(2, stack(1)))
    await run.pass()
    expect(run.going()).toEqual([1])
    await run.end(1)
    expect(run.going()).toEqual([2])
    await run.end(2)
    expect(run.going()).toEqual([3])
    await run.end(3)
    await run.status
  })

  it.each([
    ['the running one is missing from the queue read', []],
    ['the new one has no stack order', [entry(1, { state: 'in-progress' })]],
  ])('runs a repository one at a time while %s', async (_name, running) => {
    const run = round()
    run.queue.splice(0)
    await settle()
    const unknown = running.length > 0 ? { stackUnknown: true as const } : {}
    run.queue.push(...running, entry(2, unknown), entry(9, { repo: 'acme/other' }))
    await run.pass()
    expect(run.going()).toEqual([1, 9])
    await run.end(1)
    expect(run.going()).toEqual([2, 9])
    await run.end(2)
    await run.end(9)
    const status = await run.status
    if (running.length > 0)
      expect(status.problems).toEqual([
        'stack order unknown for acme/widgets: its requests run one at a time',
      ])
  })

  it('stops taking them after the window, and leaves what it has not started', async () => {
    const run = round({ first: [1] }, { mode: 'wait', jobs: 2 })
    await settle()
    run.queue.push(entry(2), entry(3))
    await run.pass()
    expect(run.going()).toEqual([1, 2])
    await run.pass(PICKUP_WINDOW_MS)
    run.queue.push(entry(4))
    await run.end(1)
    expect(run.going()).toEqual([2])
    await run.end(2)
    await expect(run.status).resolves.toMatchObject({ ran: 2, skipped: [] })
    expect(run.calls.map((call) => call.pr)).toEqual([1, 2])
    expect(run.io.queue).toHaveBeenCalledTimes(2)
  })

  it('ends when its runs do, however long requests keep arriving', async () => {
    const run = round()
    await settle()
    for (let pr = 2; pr <= 10; pr++) {
      run.queue.push(entry(pr))
      await run.pass(PICKUP_WINDOW_MS / 4)
      // End the oldest once another has started, so one is always going.
      if (run.going().length > 1) await run.end(run.going()[0]!)
    }
    for (const going of run.going()) await run.end(going)
    await expect(run.status).resolves.toMatchObject({ ran: 4 })
  })

  it('lists what a configuration problem kept from starting, and reads no more', async () => {
    const run = round({ first: [1] }, { mode: 'wait', jobs: 2 })
    await settle()
    run.queue.push(entry(2), entry(3))
    await run.pass()
    await run.end(1, { exitCode: RUN_EXIT.precondition, reason: 'no plugin' })
    await run.pass()
    await run.end(2)
    await expect(run.status).resolves.toMatchObject({
      exitCode: RUN_EXIT.precondition,
      skipped: [{ repo: 'acme/widgets', pr: 3 }],
    })
    expect(run.io.queue).toHaveBeenCalledTimes(2)
  })

  it('still lists an unstarted pickup when the window closes after a configuration problem', async () => {
    const run = round({ first: [1] }, { mode: 'wait', jobs: 2 })
    await settle()
    run.queue.push(entry(2), entry(3))
    await run.pass()
    await run.end(1, { exitCode: RUN_EXIT.precondition, reason: 'no plugin' })
    await run.pass(PICKUP_WINDOW_MS)
    await run.end(2)
    await expect(run.status).resolves.toMatchObject({
      skipped: [{ repo: 'acme/widgets', pr: 3 }],
    })
  })

  it('drops the known place of a pull request once a read cannot say its stack order', async () => {
    const run = round()
    run.queue.push(entry(2, { state: 'held' }))
    await settle()
    const unknown = { stackUnknown: true as const }
    run.queue.splice(0, 2, entry(1, { state: 'in-progress', ...unknown }), entry(2, unknown))
    await run.pass()
    expect(run.going()).toEqual([1])
    await run.end(1)
    await run.end(2)
    await run.status
  })

  it('starts nothing from a read that returns after the last run ended', async () => {
    const run = round()
    await settle()
    let answer!: (entries: QueueEntry[]) => void
    run.io.queue.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    await run.pass()
    await run.end(1)
    answer([entry(2)])
    await expect(run.status).resolves.toMatchObject({ ran: 1 })
    expect(run.calls.map((call) => call.pr)).toEqual([1])
  })

  it('says a lone request with unknown stack order runs its repository one at a time', async () => {
    const run = round()
    run.queue.splice(0)
    await settle()
    await run.end(1)
    await expect(run.status).resolves.toMatchObject({
      problems: ['stack order unknown for acme/widgets: its requests run one at a time'],
    })
  })

  it('records a failed queue read once and goes on', async () => {
    const run = round()
    await settle()
    run.io.queue.mockRejectedValueOnce(new Error('gh down'))
    run.io.queue.mockRejectedValueOnce(new Error('gh down'))
    await run.pass()
    await run.pass()
    run.queue.push(entry(2))
    await run.pass()
    expect(run.going()).toEqual([1, 2])
    await run.end(1)
    await run.end(2)
    await expect(run.status).resolves.toMatchObject({
      ran: 2,
      attention: [],
      problems: ['could not read the queue: gh down'],
    })
  })
})
