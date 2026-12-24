import { describe, expect, it } from 'vitest'

import { dispatchRound } from './dispatch.mts'
import { entry, fakeIo, request, runResult, waitResult } from './dispatch-fake-io.mts'

const WAIT = { mode: 'wait', jobs: 3 } as const
const hold = (pr: number) => request(pr, { post: 'hold' })
const key = (pr: number) => `acme/widgets#${pr}`

/**
 * A request parked under `--post hold` meets every later entry into a run with the record `holds`
 * left on disk: the second round reads it as `parkedHolds` does, from what the first left behind.
 */
function twoRounds(options: Parameters<typeof fakeIo>[0]) {
  const fake = fakeIo(options)
  fake.io.parkedHolds.mockImplementation(() => new Set(fake.holds))
  return fake
}

describe('every entry into a run keeps a held request held', () => {
  it('wait event: a label event with no post still runs held while its record is on disk', async () => {
    const { io, calls } = twoRounds({ wait: waitResult({ requests: [hold(1)] }) })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([hold(1)])
  })

  it('due parked record: wait hands it back with post hold and the run keeps it', async () => {
    const { io, calls, holds } = twoRounds({ wait: waitResult({ requests: [hold(1)] }) })
    await dispatchRound(WAIT, io)
    expect(calls[0]?.post).toBe('hold')
    expect(holds.size).toBe(0)
  })

  it('deferred record: a run that failed twice leaves it, and the next queue sweep runs it held', async () => {
    const first = twoRounds({
      wait: waitResult({ requests: [hold(1)] }),
      answers: { 1: [runResult(13, { reason: 'boom' }), runResult(13, { reason: 'boom' })] },
    })
    await dispatchRound(WAIT, first.io)
    expect(first.deferred.has(key(1))).toBe(true)
    first.calls.length = 0
    first.io.queue.mockResolvedValue([entry(1)])
    first.io.run.mockImplementation(async (req) => {
      first.calls.push(req)
      return runResult(0, { pr: req.pr })
    })
    await dispatchRound({ mode: 'queue', jobs: 3 }, first.io)
    expect(first.calls).toEqual([hold(1)])
  })

  it('exit 12: the request that never started is taken held by the next queue sweep', async () => {
    const first = twoRounds({
      wait: waitResult({ requests: [request(1), hold(2)] }),
      answers: { 1: runResult(12, { pr: 1, reason: 'no plugin' }) },
    })
    first.io.queue.mockResolvedValue([
      entry(1, { stack: { root: 1, position: 1, size: 2 } }),
      entry(2, { stack: { root: 1, position: 2, size: 2 } }),
    ])
    await dispatchRound(WAIT, first.io)
    expect(first.calls.map((call) => call.pr)).toEqual([1])
    first.calls.length = 0
    first.io.run.mockImplementation(async (req) => {
      first.calls.push(req)
      return runResult(0, { pr: req.pr })
    })
    await dispatchRound({ mode: 'queue', jobs: 3 }, first.io)
    expect(first.calls.find((call) => call.pr === 2)).toEqual(hold(2))
  })

  it('exit 13 retry: both attempts run held', async () => {
    const { io, calls } = twoRounds({
      wait: waitResult({ requests: [hold(1)] }),
      answers: { 1: [runResult(13, { reason: 'boom' }), runResult(0)] },
    })
    await dispatchRound(WAIT, io)
    expect(calls).toEqual([hold(1), hold(1)])
  })

  it('killed dispatcher: the next start-up sweep runs the leftover held, forced when in progress', async () => {
    const first = twoRounds({ wait: waitResult({ requests: [hold(1)] }) })
    first.io.run.mockRejectedValue(new Error('killed'))
    await expect(dispatchRound(WAIT, first.io)).rejects.toThrow('killed')
    const old = { updatedAt: '2026-12-18T00:00:00Z' }
    const restart = fakeIo({ queue: [entry(1, { state: 'in-progress', ...old })] })
    restart.io.parkedHolds.mockImplementation(() => new Set(first.holds))
    await dispatchRound({ mode: 'start', jobs: 3 }, restart.io)
    expect(restart.calls).toEqual([{ ...hold(1), force: true }])
  })

  it('sweep: a held entry this machine has no review for is run held', async () => {
    const { io, calls } = fakeIo({ queue: [entry(1, { state: 'held' })], parked: [key(1)] })
    await dispatchRound({ mode: 'queue', jobs: 3 }, io)
    expect(calls).toEqual([hold(1)])
  })
})
