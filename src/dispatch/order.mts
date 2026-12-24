import type { QueueEntry } from '../review/index.mts'
import { keyOf } from './chains.mts'
import type { RunRequest } from './types.mts'

/** Where the queue last said each pull request sits, by `keyOf`; `null` is in no stack. */
export type StackOrder = Map<string, NonNullable<QueueEntry['stack']> | null>

export function learnStacks(order: StackOrder, entries: readonly QueueEntry[]) {
  for (const entry of entries)
    if (entry.stackUnknown === true) order.delete(keyOf(entry))
    else order.set(keyOf(entry), entry.stack ?? null)
}

/**
 * The next of `pending` to start beside `running`. One stack's requested members run one at a time,
 * lowest first; every other pull request is free. A repository with a request whose place is unknown
 * runs one at a time, so a member of a possible stack never runs beside the one it sits on.
 */
export function nextRequest(
  pending: readonly RunRequest[],
  running: readonly RunRequest[],
  order: StackOrder,
): RunRequest | undefined {
  const unordered = new Set(
    [...running, ...pending]
      .filter((request) => !order.has(keyOf(request)))
      .map((request) => request.repo.toLowerCase()),
  )
  const groupOf = (request: RunRequest) => {
    const repo = request.repo.toLowerCase()
    if (unordered.has(repo)) return repo
    const stack = order.get(keyOf(request))
    return stack ? `${repo}#stack${stack.root}` : keyOf(request)
  }
  const busy = new Set(running.map(groupOf))
  const free = pending.find((request) => !busy.has(groupOf(request)))
  if (free === undefined) return undefined
  const position = (request: RunRequest) => order.get(keyOf(request))?.position ?? 0
  return pending
    .filter((request) => groupOf(request) === groupOf(free))
    .toSorted((a, b) => position(a) - position(b))[0]
}
