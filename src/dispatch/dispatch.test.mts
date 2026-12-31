import type { QueueEntry } from '../review/index.mts'
import { describe, expect, it } from 'vitest'

import { RUN_EXIT } from '../run/output.mts'
import { sweepRequests } from './chains.mts'
import { dispatchRound, failedLine } from './dispatch.mts'
import {
  entry,
  fakeIo,
  replyAttention,
  request,
  runResult,
  waitResult,
} from './dispatch-fake-io.mts'

const WAIT = { mode: 'wait', jobs: 3 } as const

describe('concurrency', () => {
  it.each([1, 2, 4])('runs at most %i reviews at once and finishes them all', async (jobs) => {
    let open!: () => void
    const gate = new Promise<void>((resolve) => (open = resolve))
    const { io, calls, state } = fakeIo({
      wait: waitResult({ requests: [1, 2, 3, 4, 5].map((pr) => request(pr)) }),
      gate,
    })
    const round = dispatchRound({ mode: 'wait', jobs }, io)
    await new Promise((resolve) => setImmediate(resolve))
    expect(state.running).toBe(jobs)
    open()
    const status = await round
    expect(state.peak).toBe(jobs)
    expect(calls.map((call) => call.pr).toSorted((a, b) => a - b)).toEqual([1, 2, 3, 4, 5])
    expect(status).toMatchObject({ ran: 5, posted: 5, exitCode: 0, outcome: 'done', attention: [] })
  })

  it('reviews a pull request that two events named once', async () => {
    const { io, calls } = fakeIo({ wait: waitResult({ requests: [request(1), request(1)] }) })
    await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(1)
  })

  it('passes a parked request on with its hold mode', async () => {
    const { io, calls } = fakeIo({ wait: waitResult({ requests: [request(1, { post: 'hold' })] }) })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([request(1, { post: 'hold' })])
  })

  it('stops starting runs after a configuration problem', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [1, 2, 3, 4].map((pr) => request(pr)) }),
      answers: { 1: runResult(12, { pr: 1, reason: 'no plugin' }) },
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls.map((call) => call.pr)).toEqual([1, 2, 3])
    expect(status).toMatchObject({
      exitCode: RUN_EXIT.precondition,
      outcome: 'error',
      attention: [
        { kind: 'configuration', pr: 1, reason: 'no plugin' },
        { kind: 'skipped', pr: 4 },
      ],
      skipped: [{ repo: 'acme/widgets', pr: 4 }],
    })
  })
})

describe('stacks', () => {
  it('runs the requested members of a stack bottom-up, one at a time, and never the others', async () => {
    const order: string[] = []
    const { io, answerWith } = fakeIo({
      wait: waitResult({ requests: [request(12), request(10), request(30)] }),
      queue: [
        entry(10, { stack: { root: 10, position: 0, size: 3 } }),
        entry(12, { stack: { root: 10, position: 2, size: 3 } }),
        entry(30),
      ],
    })
    answerWith(async (req) => {
      order.push(`start ${req.pr}`)
      await new Promise((resolve) => setImmediate(resolve))
      order.push(`end ${req.pr}`)
      return runResult(0, { pr: req.pr })
    })
    await dispatchRound(WAIT, io)
    const stack = order.filter((item) => !item.endsWith(' 30'))
    expect(stack).toEqual(['start 10', 'end 10', 'start 12', 'end 12'])
    expect(order).toContain('start 30')
    expect(order.indexOf('start 30')).toBeLessThan(order.indexOf('end 10'))
  })

  it('runs unordered, and says so, when the queue cannot be read for the stack order', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [request(2), request(1)] }),
      queue: new Error('gh down'),
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(2)
    expect(status.problems).toEqual([
      'could not read the queue: gh down',
      'stack order unknown for acme/widgets: its requests run one at a time',
    ])
    expect(status.attention).toEqual([])
  })
})

describe('retry', () => {
  it('runs a failed review once more and counts a posted retry as routine', async () => {
    const { io, calls, outbox } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: { 1: [runResult(13, { reason: 'boom' }), runResult(0)] },
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(2)
    expect(status).toMatchObject({ posted: 1, exitCode: 0, attention: [] })
    expect(JSON.parse([...outbox.values()][0] as string)).toMatchObject({ attempts: 2 })
  })

  it('reports a review that failed again after its one retry', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: { 1: [runResult(13, { reason: 'boom' }), runResult(13, { reason: 'boom again' })] },
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(2)
    expect(status.attention).toMatchObject([{ kind: 'failed', pr: 1, reason: 'boom again' }])
    expect(status.exitCode).toBe(RUN_EXIT.held)
  })

  it('reports a retry that finds the finished review still unposted', async () => {
    const { io } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: {
        1: [runResult(13, { reason: 'x' }), runResult(11, { reason: 'unposted review' })],
      },
    })
    const status = await dispatchRound(WAIT, io)
    expect(status.attention).toMatchObject([{ kind: 'failed', reason: 'unposted review' }])
  })

  it.each([
    [
      'may have posted',
      { reason: 'the review may or may not have posted; look at the pull request' },
    ],
    [
      'a usage limit',
      { reason: 'limit', usageLimit: { harness: 'claude', resetText: null, resetsAt: null } },
    ],
  ])('does not retry when %s', async (_name, fields) => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: { 1: runResult(13, fields) },
    })
    await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(1)
  })

  it('does not retry a noop', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: { 1: runResult(11, { reason: 'already reviewed' }) },
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(1)
    expect(status.attention).toEqual([])
  })
})

describe('sweeps', () => {
  const entries = [
    entry(1),
    entry(2, { state: 'in-progress' }),
    entry(3, { state: 'held', runDir: '/runs/3' }),
    entry(4, { state: 'held' }),
  ]

  it('takes requested entries and held ones this machine has no review for, after a gap', async () => {
    const { io, calls } = fakeIo({ wait: waitResult({ gap: true }), queue: entries })
    const status = await dispatchRound(WAIT, io)
    expect(calls.map((call) => call.pr).toSorted((a, b) => a - b)).toEqual([1, 4])
    expect(calls.every((call) => call.force === undefined)).toBe(true)
    expect(status).toMatchObject({ gap: true, source: 'wait', ran: 2 })
  })

  it('sweeps instead of waiting at start-up, and forces entries an earlier session abandoned', async () => {
    const { io, calls } = fakeIo({ queue: entries })
    const status = await dispatchRound({ mode: 'start', jobs: 3 }, io)
    expect(io.wait).not.toHaveBeenCalled()
    expect(calls.find((call) => call.pr === 2)).toMatchObject({ force: true })
    expect(calls).toHaveLength(3)
    expect(status.source).toBe('sweep')
  })

  it('sweeps when hook-harness is down, and does not call that a problem for a person', async () => {
    const { io, calls } = fakeIo({
      wait: { outcome: 'error', exitCode: 13, error: 'outage' },
      queue: [entry(1)],
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toHaveLength(1)
    expect(status).toMatchObject({ outage: true, attention: [] })
  })

  it('keeps a request the wait line carries over the same one from the queue', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ gap: true, requests: [request(1, { post: 'hold' })] }),
      queue: [entry(1)],
    })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([request(1, { post: 'hold' })])
  })

  it('lists each incomplete hold this machine has, with what posting it takes', async () => {
    const held = entry(4, { state: 'held', runDir: '/r/4', incomplete: ['rules timeout: t'] })
    const { io, outbox, calls } = fakeIo({ queue: [held, entry(5, { state: 'held' })] })
    const status = await dispatchRound({ mode: 'start', jobs: 3 }, io)
    expect(calls.map((call) => call.pr)).toEqual([5])
    expect(status.attention).toMatchObject([
      { kind: 'held', pr: 4, reason: 'incomplete: rules timeout: t' },
    ])
    expect(
      JSON.parse(outbox.get(status.attention[0]!.outbox!.replace('/state/outbox/', ''))!).line,
    ).toMatchObject({
      runDir: '/r/4',
      postCommand: expect.stringContaining('post --repo acme/widgets --pr 4 --head-sha'),
    })
  })

  it('names every rule of a swept hold, and whether it still waits for a person', async () => {
    const incomplete = ['rules timeout: t']
    const at = (pr: number, more: Partial<QueueEntry>) =>
      entry(pr, { state: 'held', runDir: `/r/${pr}`, incomplete, ...more })
    const queue = [
      at(4, { held: ['incomplete'] }),
      at(5, { held: ['incomplete', 'flagged'] }),
      at(6, { held: ['incomplete'], covered: true }),
      at(7, { held: ['incomplete', 'unknown-rules'], covered: true }),
    ]
    const { io, outbox } = fakeIo({ queue })
    const status = await dispatchRound({ mode: 'start', jobs: 3 }, io)
    expect(status.attention.map((item) => [item.pr, item.reason])).toEqual([
      [4, 'incomplete: rules timeout: t'],
      [5, 'incomplete: rules timeout: t; also held by flagged: waits for a person'],
      [6, 'incomplete: rules timeout: t; the gap is recorded as covered'],
    ])
    const line = JSON.parse(
      outbox.get(status.attention[1]!.outbox!.replace('/state/outbox/', ''))!,
    ).line
    expect(line).toMatchObject({ held: ['incomplete', 'flagged'], explainPath: '/r/5/explain.md' })
  })

  it('tells a person when a sweep cannot read the queue', async () => {
    const { io, calls } = fakeIo({ wait: waitResult({ gap: true }), queue: new Error('gh down') })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toEqual([])
    expect(status.attention).toMatchObject([
      { kind: 'failed', reason: 'could not read the queue: gh down' },
    ])
  })

  it('lists no request from an empty queue', () => {
    expect(sweepRequests([], true, new Set(), new Date())).toEqual([])
  })
})

describe('wait results', () => {
  it('stops on a configuration problem before any run', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ outcome: 'error', exitCode: 12, error: 'no hook-harness login' }),
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls).toEqual([])
    expect(status).toMatchObject({
      exitCode: 12,
      outcome: 'error',
      attention: [{ kind: 'configuration', reason: 'no hook-harness login' }],
    })
  })

  it('names a wait that failed without saying why', async () => {
    const { io } = fakeIo({ wait: { outcome: 'error', exitCode: 12, error: null } })
    expect((await dispatchRound(WAIT, io)).attention[0]?.reason).toBe('wait failed')
  })

  it('is idle at the timeout with nothing to do', async () => {
    const { io } = fakeIo({
      wait: waitResult({ outcome: 'timeout', exitCode: 11, timedOut: true }),
    })
    expect(await dispatchRound(WAIT, io)).toMatchObject({ outcome: 'idle', exitCode: 11, ran: 0 })
  })

  it('lists a replies run that needs a person, with an outbox file for each', async () => {
    const heldReply = replyAttention(7)
    const failed = replyAttention(8, {
      outcome: 'error',
      exitCode: 13,
      reason: 'x',
      attention: ['calls use the local gh login'],
    })
    const flagged = replyAttention(9, {
      outcome: 'applied',
      exitCode: 0,
      reason: null,
      attention: ['wrote as gh'],
    })
    const { io, outbox } = fakeIo({
      wait: waitResult({ attention: [heldReply, failed, flagged] }),
    })
    const status = await dispatchRound(WAIT, io)
    expect(status.attention.map((item) => [item.kind, item.pr, item.reason])).toEqual([
      ['reply-held', 7, 'a reply hold'],
      ['reply-failed', 8, 'x; calls use the local gh login'],
      ['flagged', 9, 'wrote as gh'],
    ])
    expect(outbox.size).toBe(3)
    expect(status.attention.every((item) => item.outbox !== null)).toBe(true)
    expect(status.exitCode).toBe(RUN_EXIT.held)
  })

  it('carries the problems wait listed', async () => {
    const { io } = fakeIo({ wait: waitResult({ problems: ['a read failed'] }) })
    expect((await dispatchRound(WAIT, io)).problems).toEqual(['a read failed'])
  })
})

describe('outbox', () => {
  it('writes one file per finished run with the whole JSON line, and lists the held one', async () => {
    const held = runResult(10, { pr: 2, reason: 'held', postCommand: 'code-reviewer post ...' })
    const { io, outbox } = fakeIo({
      wait: waitResult({ requests: [request(1), request(2)] }),
      answers: { 2: held },
    })
    const status = await dispatchRound(WAIT, io)
    expect([...outbox.keys()].toSorted((a, b) => a.localeCompare(b))).toEqual([
      '2026-12-19T01-02-03-456Z-run-acme_widgets-1.json',
      '2026-12-19T01-02-03-456Z-run-acme_widgets-2.json',
    ])
    const saved = JSON.parse(
      outbox.get('2026-12-19T01-02-03-456Z-run-acme_widgets-2.json') as string,
    )
    expect(saved).toEqual({ attempts: 1, line: held, lines: [held] })
    expect(status.attention).toEqual([
      {
        kind: 'held',
        repo: 'acme/widgets',
        pr: 2,
        reason: 'held',
        outbox: '/state/outbox/2026-12-19T01-02-03-456Z-run-acme_widgets-2.json',
      },
    ])
    expect(status).toMatchObject({ ran: 2, posted: 1, exitCode: 10, outcome: 'attention' })
  })

  it('leaves a routine post out of the status', async () => {
    const { io, outbox } = fakeIo({ wait: waitResult({ requests: [request(1)] }) })
    const status = await dispatchRound(WAIT, io)
    expect(status.attention).toEqual([])
    expect(outbox.size).toBe(1)
  })
})

it('turns a child with no result into a failed line', () => {
  expect(failedLine(request(3), 'no json')).toMatchObject({
    outcome: 'error',
    exitCode: 13,
    pr: 3,
    reason: 'no json',
  })
})

describe('the sweep a gap owes', () => {
  it('is reported done only after the runs of the sweep', async () => {
    const { io, answerWith } = fakeIo({
      wait: waitResult({ outcome: 'gap', gap: true }),
      queue: [entry(1)],
    })
    answerWith(async (req) => {
      expect(io.gapSwept).not.toHaveBeenCalled()
      return runResult(0, { pr: req.pr })
    })
    await dispatchRound(WAIT, io)
    expect(io.run).toHaveBeenCalledTimes(1)
    expect(io.gapSwept).toHaveBeenCalledTimes(1)
  })

  it('stays owed when the queue cannot be read', async () => {
    const { io } = fakeIo({
      wait: waitResult({ outcome: 'gap', gap: true }),
      queue: new Error('HTTP 502'),
    })
    await dispatchRound(WAIT, io)
    expect(io.gapSwept).not.toHaveBeenCalled()
  })

  it('pauses longer before each round while the queue cannot be read, then resets', async () => {
    const wait = waitResult({ outcome: 'gap', gap: true })
    const failing = fakeIo({ wait, queue: new Error('HTTP 502') })
    await dispatchRound(WAIT, failing.io)
    await dispatchRound(WAIT, failing.io)
    expect(failing.io.sleep).toHaveBeenCalledWith(30_000)
    expect(failing.state.failures).toBe(2)
    const read = fakeIo({ wait, queue: [], failures: 2 })
    await dispatchRound(WAIT, read.io)
    expect(read.io.sleep).toHaveBeenCalledWith(60_000)
    expect(read.state.failures).toBe(0)
  })
})
