import { RUN_EXIT, type RunLine } from '../run/output.mts'
import { keyOf } from './chains.mts'
import { isRetryable } from './classify.mts'
import { nextRequest, type StackOrder } from './order.mts'
import { PICKUP_INTERVAL_MS, type Pickup } from './pickup.mts'
import type { DispatchIo, RunRequest } from './types.mts'

/** `lines` holds every attempt's line in order; `line` is the last. */
export type Finished = { request: RunRequest; line: RunLine; lines: RunLine[]; attempts: number }

/** One run, and a second when the first failed in a way a retry can fix. */
async function runWithRetry(request: RunRequest, io: DispatchIo): Promise<Finished> {
  const first = await io.run(request)
  if (!isRetryable(first)) return { request, line: first, lines: [first], attempts: 1 }
  const second = await io.run(request)
  return { request, line: second, lines: [first, second], attempts: 2 }
}

/**
 * Runs `requests` with at most `jobs` at once, calling `onFinished` as each run ends. While a slot
 * is free and a run is going, `pickup` adds the queue's new requests: when a run ends, and every
 * `PICKUP_INTERVAL_MS`. A pull request is taken again only after a run of it posted. Once `pickup`
 * closes, what it added and has not started is left to the next round. A configuration problem
 * (exit 12) stops new runs; the requests that never started are returned.
 */
export async function runPool(
  requests: readonly RunRequest[],
  jobs: number,
  io: DispatchIo,
  order: StackOrder,
  pickup: Pickup,
  onFinished: (finished: Finished) => void,
): Promise<RunRequest[]> {
  let pending = [...requests]
  const seen = new Set(requests.map(keyOf))
  /** Posted since the last queue read began, so still in `seen`. */
  const posted: string[] = []
  const added = new Set<RunRequest>()
  const running = new Map<RunRequest, Promise<void>>()
  const failures: unknown[] = []
  let stopped = false
  /** A run ended, or the interval passed, since the last queue read. */
  let due = false

  const start = (request: RunRequest) => {
    pending = pending.filter((other) => other !== request)
    const run = runWithRetry(request, io)
      .then((finished) => {
        onFinished(finished)
        if (finished.line.outcome === 'posted') posted.push(keyOf(request))
        if (finished.line.exitCode === RUN_EXIT.precondition) stopped = true
      })
      .catch((error: unknown) => {
        // Stop scheduling, but let the runs already started finish before the failure surfaces.
        stopped = true
        failures.push(error)
      })
      .finally(() => {
        running.delete(request)
        due = true
      })
    running.set(request, run)
  }

  for (;;) {
    const open = pickup.open()
    // After exit 12 they stay, to be returned as never started.
    if (!open && !stopped) pending = pending.filter((request) => !added.has(request))
    while (!stopped && running.size < jobs) {
      const next = nextRequest(pending, [...running.keys()], order)
      if (next === undefined) break
      start(next)
    }
    if (running.size === 0) break
    const wanted = open && !stopped && running.size < jobs
    if (wanted && due) {
      due = false
      // The claim took the request label off, so a request seen now is new. Released only here: a
      // read that began before the run ended can still show the request that run answered.
      for (const key of posted.splice(0)) seen.delete(key)
      const found = await pickup.read(seen)
      // The last run ended during the read: the round is over, so what it found waits.
      if (running.size === 0) continue
      for (const request of found) {
        seen.add(keyOf(request))
        added.add(request)
        pending.push(request)
      }
      continue
    }
    const timer = new AbortController()
    const interval = wanted
      ? [
          io.sleep(PICKUP_INTERVAL_MS, timer.signal).then(
            () => {
              due = true
            },
            () => undefined,
          ),
        ]
      : []
    await Promise.race([...running.values(), ...interval])
    timer.abort()
  }
  if (failures.length > 0) throw failures[0]
  return pending
}
