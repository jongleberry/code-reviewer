import { describe, expect, it } from 'vitest'

import { dispatchRound } from './dispatch.mts'
import { entry, fakeIo, request, runResult, waitResult } from './dispatch-fake-io.mts'

const WAIT = { mode: 'wait', jobs: 3 } as const

describe('a parked hold request', () => {
  const queue = [
    entry(1),
    entry(2, { state: 'held' }),
    entry(3, { state: 'in-progress' }),
    entry(4),
  ]

  it.each([
    ['a gap sweep', WAIT, waitResult({ gap: true })],
    ['a start-up sweep', { mode: 'start', jobs: 3 } as const, undefined],
    ['a queue sweep', { mode: 'queue', jobs: 3 } as const, undefined],
  ])('keeps --post hold in %s', async (_name, options, wait) => {
    const { io, calls } = fakeIo({
      ...(wait === undefined ? {} : { wait }),
      queue,
      parked: ['acme/widgets#1', 'acme/widgets#2', 'acme/widgets#3'],
    })
    await dispatchRound(options, io)
    const post = Object.fromEntries(calls.map((call) => [call.pr, call.post]))
    expect(post).toMatchObject({ 1: 'hold', 2: 'hold', 4: undefined })
    if (options.mode === 'start') expect(post[3]).toBe('hold')
  })
})

describe('the sweep modes', () => {
  const queue = [entry(1, { state: 'in-progress' }), entry(2)]

  it('forces an in-progress entry only at session start', async () => {
    const start = fakeIo({ queue })
    await dispatchRound({ mode: 'start', jobs: 3 }, start.io)
    expect(start.calls.find((call) => call.pr === 1)).toMatchObject({ force: true })
    const again = fakeIo({ queue })
    await dispatchRound({ mode: 'queue', jobs: 3 }, again.io)
    expect(again.calls.map((call) => call.pr)).toEqual([2])
    expect(again.io.wait).not.toHaveBeenCalled()
  })
})

describe('a request a configuration problem kept from starting', () => {
  it('is listed, with the later members of its stack', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [request(10), request(11), request(20)] }),
      queue: [
        entry(10, { stack: { root: 10, position: 1, size: 2 } }),
        entry(11, { stack: { root: 10, position: 2, size: 2 } }),
        entry(20),
      ],
      answers: { 10: runResult(12, { pr: 10, reason: 'bad config' }) },
    })
    const status = await dispatchRound(WAIT, io)
    expect(calls.map((call) => call.pr)).not.toContain(11)
    expect(status.skipped).toEqual([{ repo: 'acme/widgets', pr: 11 }])
    expect(status.attention.map((item) => item.kind)).toContain('skipped')
  })
})

describe('an unknown stack order', () => {
  it('runs one at a time, and says so, when the open pull requests could not be read', async () => {
    const { io, state } = fakeIo({
      wait: waitResult({ requests: [request(1), request(2), request(3)] }),
      queue: [1, 2, 3].map((pr) => entry(pr, { stackUnknown: true })),
    })
    const status = await dispatchRound(WAIT, io)
    expect(state.peak).toBe(1)
    expect(status.problems).toEqual([
      'stack order unknown for acme/widgets: its requests run one at a time',
    ])
  })

  it('keeps a repository whose order is known concurrent', async () => {
    const { io, state } = fakeIo({
      wait: waitResult({ requests: [request(1), request(2)] }),
      queue: [entry(1), entry(2)],
      gate: new Promise((resolve) => setTimeout(resolve, 10)),
    })
    await dispatchRound(WAIT, io)
    expect(state.peak).toBe(2)
  })
})

describe('a finished run', () => {
  it('reaches the outbox and the attention list before the slow run ends', async () => {
    let finishSlow!: () => void
    const slow = new Promise<void>((resolve) => (finishSlow = resolve))
    const { io, outbox } = fakeIo({
      wait: waitResult({ requests: [request(1), request(2)] }),
      answers: { 1: runResult(10, { pr: 1, reason: 'held' }) },
      queue: [entry(1), entry(2)],
    })
    const inner = io.run.getMockImplementation()!
    io.run.mockImplementation(async (req) => {
      if (req.pr === 2) await slow
      return inner(req)
    })
    const round = dispatchRound(WAIT, io)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect([...outbox.keys()].some((name) => name.endsWith('-1.json'))).toBe(true)
    expect([...outbox.keys()].some((name) => name.endsWith('-2.json'))).toBe(false)
    finishSlow()
    expect((await round).attention).toMatchObject([{ kind: 'held', pr: 1 }])
  })

  it('lists the outbox file of a run that reported friction, even a routine one', async () => {
    const friction = [{ step: 'select', note: 'slow' }] as never
    const { io } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: { 1: runResult(0, { pr: 1, friction }) },
    })
    const status = await dispatchRound(WAIT, io)
    expect(status.attention).toEqual([])
    expect(status.friction).toEqual([
      {
        repo: 'acme/widgets',
        pr: 1,
        outbox: '/state/outbox/2026-12-19T01-02-03-456Z-run-acme_widgets-1.json',
      },
    ])
  })
})

describe('a failing wait', () => {
  const failed = { outcome: 'error', exitCode: 13, error: 'TypeError: x' } as const

  it('is reported, counted and swept', async () => {
    const { io, state, calls } = fakeIo({ wait: failed, queue: [entry(1)] })
    const status = await dispatchRound(WAIT, io)
    expect(status.problems).toEqual(['wait failed: TypeError: x'])
    expect(state.failures).toBe(1)
    expect(calls).toHaveLength(1)
    expect(status.attention).toEqual([])
    // No backoff pause; a mid-round interval passes a signal as well.
    expect(io.sleep).not.toHaveBeenCalledWith(expect.any(Number))
  })

  it('names a failure that gave no reason', async () => {
    const { io } = fakeIo({ wait: { outcome: 'error', exitCode: 13, error: null } })
    expect((await dispatchRound(WAIT, io)).problems).toEqual(['wait failed: no reason given'])
  })

  it('pauses longer after each failed round, and lists the failure from the third', async () => {
    const second = fakeIo({ wait: failed, failures: 1 })
    expect((await dispatchRound(WAIT, second.io)).attention).toEqual([])
    expect(second.io.sleep).toHaveBeenCalledWith(30_000)
    const third = fakeIo({ wait: failed, failures: 2 })
    const status = await dispatchRound(WAIT, third.io)
    expect(third.io.sleep).toHaveBeenCalledWith(60_000)
    expect(status).toMatchObject({
      exitCode: 10,
      attention: [{ kind: 'wait-failing', reason: 'wait failed 3 rounds in a row: TypeError: x' }],
    })
  })

  it('caps the pause', async () => {
    const { io } = fakeIo({ wait: failed, failures: 40 })
    await dispatchRound(WAIT, io)
    expect(io.sleep).toHaveBeenCalledWith(600_000)
  })

  it('forgets the streak once wait works again, and touches nothing when there is none', async () => {
    const failing = fakeIo({ failures: 2 })
    await dispatchRound(WAIT, failing.io)
    expect(failing.state.failures).toBe(0)
    const fine = fakeIo()
    await dispatchRound(WAIT, fine.io)
    expect(fine.io.setWaitFailures).not.toHaveBeenCalled()
  })
})

describe('stacked requests missing from the queue read', () => {
  it('run one at a time, and say so, when the queue does not list them', async () => {
    const { io, state } = fakeIo({
      wait: waitResult({ requests: [request(1), request(2), request(3)] }),
      queue: [entry(1)],
    })
    const status = await dispatchRound(WAIT, io)
    expect(state.peak).toBe(1)
    expect(status.problems).toEqual([
      'stack order unknown for acme/widgets: its requests run one at a time',
    ])
  })
})

describe('a wait that cannot run or prints no line', () => {
  it('is an outage: reported, counted, paced and swept', async () => {
    const { io, state, calls } = fakeIo({ wait: new Error('spawn ENOENT'), queue: [entry(1)] })
    const status = await dispatchRound(WAIT, io)
    expect(status.problems).toEqual(['wait failed: spawn ENOENT'])
    expect(state.failures).toBe(1)
    expect(calls).toHaveLength(1)
    expect(status).toMatchObject({ outage: true, exitCode: 0 })
  })

  it('lists wait-failing from the third crash in a row', async () => {
    const { io } = fakeIo({ wait: new Error('killed'), failures: 2 })
    const status = await dispatchRound(WAIT, io)
    expect(io.sleep).toHaveBeenCalledWith(60_000)
    expect(status.attention).toMatchObject([{ kind: 'wait-failing' }])
  })
})

describe('a start-up sweep and a fresh claim', () => {
  const live = entry(1, { state: 'in-progress', updatedAt: '2026-12-19T00:50:00Z' })
  const abandoned = entry(2, { state: 'in-progress', updatedAt: '2026-12-19T00:10:00Z' })

  it('leaves an in-progress entry alone while its claim is fresh, and says so', async () => {
    const { io, calls } = fakeIo({ queue: [live, abandoned] })
    const status = await dispatchRound({ mode: 'start', jobs: 3 }, io)
    expect(calls).toEqual([{ ...request(2), force: true }])
    expect(status.problems).toEqual([expect.stringContaining('acme/widgets#1 is in progress')])
  })

  it('says nothing about fresh claims in a queue sweep, which never forces', async () => {
    const { io, calls } = fakeIo({ queue: [live] })
    const status = await dispatchRound({ mode: 'queue', jobs: 3 }, io)
    expect(calls).toEqual([])
    expect(status.problems).toEqual([])
  })
})

describe('a retried run', () => {
  it('keeps both attempts in the outbox and lists what the first one left behind', async () => {
    const { io, outbox } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: {
        1: [
          runResult(13, { reason: 'boom', problems: ['could not release the claim'] }),
          runResult(0, { friction: [{ step: 'select', note: 'slow' }] as never }),
        ],
      },
    })
    const status = await dispatchRound(WAIT, io)
    const saved = JSON.parse([...outbox.values()][0] as string) as {
      attempts: number
      lines: { exitCode: number }[]
    }
    expect(saved.attempts).toBe(2)
    expect(saved.lines.map((line) => line.exitCode)).toEqual([13, 0])
    expect(status.attention).toMatchObject([
      { kind: 'problems', reason: 'first attempt: could not release the claim' },
    ])
    expect(status.friction).toHaveLength(1)
  })

  it('lists friction only the first attempt reported', async () => {
    const { io } = fakeIo({
      wait: waitResult({ requests: [request(1)] }),
      answers: {
        1: [
          runResult(13, { reason: 'boom', friction: [{ step: 'select', note: 'slow' }] as never }),
          runResult(0),
        ],
      },
    })
    const status = await dispatchRound(WAIT, io)
    expect(status.friction).toHaveLength(1)
    expect(status.attention).toEqual([])
  })
})
