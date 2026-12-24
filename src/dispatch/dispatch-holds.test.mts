import { describe, expect, it } from 'vitest'

import { dispatchRound } from './dispatch.mts'
import { entry, fakeIo, request, runResult, waitResult } from './dispatch-fake-io.mts'

const WAIT = { mode: 'wait', jobs: 3 } as const
const hold = (pr: number) => request(pr, { post: 'hold' })
const key = (pr: number) => `acme/widgets#${pr}`

/**
 * Every way a request that keeps `--post hold` can leave `wait` and miss a run that keeps it.
 * `holds` is what is on disk: `wait` leaves the parked record of each request it returns, and only
 * `releaseParked` drops it.
 */
describe('a request that keeps --post hold', () => {
  it('is on disk before any run starts, so a dispatcher killed after wait loses nothing', async () => {
    const { io, holds } = fakeIo({ wait: waitResult({ requests: [hold(1)] }) })
    const onDiskAtStart: boolean[] = []
    io.run.mockImplementation(async (req) => {
      onDiskAtStart.push(holds.has(key(req.pr)))
      return runResult(0, { pr: req.pr })
    })
    await dispatchRound(WAIT, io)
    expect(onDiskAtStart).toEqual([true])
  })

  it('is dropped from disk once a run has posted, held or declined it', async () => {
    const { io, holds } = fakeIo({
      wait: waitResult({ requests: [hold(1), hold(2), hold(3)] }),
      answers: {
        2: runResult(10, { pr: 2, reason: 'held' }),
        3: runResult(11, { pr: 3, reason: 'already reviewed' }),
      },
    })
    await dispatchRound(WAIT, io)
    expect([...holds]).toEqual([])
  })

  it('stays on disk when a later run of the round exits 12 and it never starts, as does the one that exited 12', async () => {
    const { io, holds, calls } = fakeIo({
      wait: waitResult({ requests: [request(1), hold(2), hold(3), hold(4)] }),
      answers: { 1: runResult(12, { pr: 1, reason: 'no plugin' }) },
    })
    await dispatchRound(WAIT, io)
    expect(calls.map((call) => call.pr)).toEqual([1, 2, 3])
    expect([...holds]).toEqual([key(1), key(4)])
  })

  it('stays on disk when its own run exits 12 on its preconditions', async () => {
    const { io, holds } = fakeIo({
      wait: waitResult({ requests: [hold(1)] }),
      answers: { 1: runResult(12, { pr: 1, reason: 'no plugin' }) },
    })
    await dispatchRound(WAIT, io)
    expect([...holds]).toEqual([key(1)])
  })

  it('stays on disk after a run that failed twice, so the next round runs it held again', async () => {
    const { io, holds, calls } = fakeIo({
      wait: waitResult({ requests: [hold(1)] }),
      answers: { 1: [runResult(13, { reason: 'boom' }), runResult(13, { reason: 'boom' })] },
    })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([hold(1), hold(1)])
    expect([...holds]).toEqual([key(1)])
  })

  it('moves an hour on when its run failed or hit a configuration problem, so wait reads new events next round', async () => {
    const { io, deferred } = fakeIo({
      wait: waitResult({ requests: [hold(1), hold(2), hold(3)] }),
      answers: {
        1: [runResult(13, { reason: 'boom' }), runResult(13, { reason: 'boom' })],
        2: runResult(12, { pr: 2, reason: 'no plugin' }),
        3: runResult(0, { pr: 3 }),
      },
    })
    await dispatchRound(WAIT, io)
    expect(Object.fromEntries(deferred)).toEqual({
      [key(1)]: '2026-12-19T02:02:03.456Z',
      [key(2)]: '2026-12-19T02:02:03.456Z',
    })
  })

  it('is not moved when the run parked it again for a usage limit', async () => {
    const parked = runResult(13, { pr: 1, reason: 'limit', parkedUntil: '2999-01-01T00:00:00Z' })
    const { io, deferred } = fakeIo({
      wait: waitResult({ requests: [hold(1)] }),
      answers: { 1: parked },
    })
    await dispatchRound(WAIT, io)
    expect(deferred.size).toBe(0)
  })

  it('stays on disk when the run parked it again for a usage limit', async () => {
    const parked = runResult(11, { pr: 1, reason: 'parked', parkedUntil: '2999-01-01T00:00:00Z' })
    const { io, holds } = fakeIo({
      wait: waitResult({ requests: [hold(1)] }),
      answers: { 1: parked },
    })
    await dispatchRound(WAIT, io)
    expect([...holds]).toEqual([key(1)])
  })

  it('keeps its mode through a retry and through a stack chain', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ requests: [hold(11), hold(10)] }),
      queue: [
        entry(10, { stack: { root: 10, position: 1, size: 2 } }),
        entry(11, { stack: { root: 10, position: 2, size: 2 } }),
      ],
      answers: { 10: [runResult(13, { pr: 10, reason: 'boom' }), runResult(0, { pr: 10 })] },
    })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([hold(10), hold(10), hold(11)])
  })

  it('is not mixed up with a request that never had a hold, nor with a sweep', async () => {
    const plain = fakeIo({ wait: waitResult({ requests: [request(1)] }) })
    await dispatchRound(WAIT, plain.io)
    const swept = fakeIo({ queue: [entry(2)], parked: [key(2)] })
    await dispatchRound({ mode: 'queue', jobs: 3 }, swept.io)
    expect(swept.calls).toEqual([{ ...request(2), post: 'hold' }])
  })

  it('runs held when a label event returned it without post while its record waits', async () => {
    const { io, calls } = fakeIo({ wait: waitResult({ requests: [request(1)] }), parked: [key(1)] })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([hold(1)])
  })

  it('lets the swept request win only when wait did not return it', async () => {
    const { io, calls } = fakeIo({
      wait: waitResult({ gap: true, requests: [hold(1)] }),
      queue: [entry(1), entry(2)],
      parked: [key(2)],
    })
    await dispatchRound(WAIT, io)
    expect(calls.map((call) => [call.pr, call.post])).toEqual([
      [1, 'hold'],
      [2, 'hold'],
    ])
  })

  it('is on disk when the dispatcher dies after wait and before any run', async () => {
    const { io, holds } = fakeIo({ wait: waitResult({ requests: [hold(1)] }) })
    io.run.mockRejectedValue(new Error('killed'))
    await expect(dispatchRound(WAIT, io)).rejects.toThrow('killed')
    expect([...holds]).toEqual([key(1)])
  })

  it('survives an outage of wait and a sweep', async () => {
    const { io, holds } = fakeIo({
      wait: Object.assign(new Error('spawn failed'), {}),
      queue: [entry(5)],
      parked: [key(5)],
    })
    await dispatchRound(WAIT, io)
    expect(holds.has(key(5))).toBe(false)
    expect(io.run).toHaveBeenCalledWith({ ...request(5), post: 'hold' })
  })
})
