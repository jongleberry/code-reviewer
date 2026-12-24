import type { QueueEntry } from '../review/index.mts'
import { keyOf, sweepRequests } from './chains.mts'
import { learnStacks, type StackOrder } from './order.mts'
import type { DispatchIo, RunRequest } from './types.mts'

/** How often the queue is read while a job slot stays free and no run ends. */
export const PICKUP_INTERVAL_MS = 2 * 60_000
/**
 * How long after its first run a round takes new requests. A round reports when it ends, so a
 * steady stream of requests must not hold a held or failed review back without bound.
 */
export const PICKUP_WINDOW_MS = 30 * 60_000

export const noteOnce = (problems: string[], problem: string) => {
  if (!problems.includes(problem)) problems.push(problem)
}

export const unorderedProblem = (repo: string) =>
  `stack order unknown for ${repo.toLowerCase()}: its requests run one at a time`

/** The queue's new requests for a round that is already running. */
export type Pickup = {
  /** Whether the round still takes new requests. */
  open(): boolean
  /** The `requested` entries the round has not `seen`; never an in-progress one, which may be live. */
  read(seen: ReadonlySet<string>): Promise<RunRequest[]>
}

export function pickupFrom(io: DispatchIo, order: StackOrder, problems: string[]): Pickup {
  const closes = io.now().getTime() + PICKUP_WINDOW_MS
  return {
    open: () => io.now().getTime() < closes,
    read: async (seen) => {
      let entries: QueueEntry[]
      try {
        entries = await io.queue()
      } catch (error) {
        noteOnce(problems, `could not read the queue: ${(error as Error).message}`)
        return []
      }
      learnStacks(order, entries)
      const live = new Set(entries.filter((entry) => entry.state === 'in-progress').map(keyOf))
      const waiting = io.parkedWaiting()
      const fresh = entries.filter((entry) => {
        const key = keyOf(entry)
        return entry.state === 'requested' && !seen.has(key) && !live.has(key) && !waiting.has(key)
      })
      for (const entry of fresh)
        if (entry.stackUnknown === true) noteOnce(problems, unorderedProblem(entry.repo))
      return sweepRequests(fresh, false, io.parkedHolds(), io.now())
    },
  }
}
