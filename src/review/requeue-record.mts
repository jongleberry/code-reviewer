import { join } from 'node:path'

import type { TrackerIo } from '../tracker/types.mts'
import type { PullTarget } from './target.mts'

/** How long a requeue record lets `wait` accept this reviewer's own request label event. */
export const REQUEUE_RECORD_MAX_AGE_MS = 60 * 60 * 1000

/**
 * One file per pull request in the state directory, beside the `wait` cursor. An empty file is no
 * record: the tracker has no delete.
 */
const recordPath = (store: TrackerIo, pull: PullTarget) =>
  join(store.dir, `requeue-${pull.repo.toLowerCase().replace('/', '-')}-${pull.pr}.json`)

/**
 * Notes that this machine put the request label back on `pull`, for the head it gave up on. `wait`
 * drops this reviewer's own label events, so without the record it would never offer the pull
 * request again.
 */
export function writeRequeue(
  store: TrackerIo,
  pull: PullTarget,
  headSha: string | null | undefined,
) {
  const record = { head: headSha ?? null, at: store.now().toISOString() }
  store.write(recordPath(store, pull), JSON.stringify(record))
}

/** Forgets the record, as when the label step it announced failed. */
export function clearRequeue(store: TrackerIo, pull: PullTarget) {
  store.write(recordPath(store, pull), '')
}

/**
 * Whether a fresh record exists for `pull`. It is consumed either way: a record is read once, and
 * one older than `REQUEUE_RECORD_MAX_AGE_MS` or unreadable never lets an event through. When both
 * the record and the caller know a head and they are the same, the head did not move since the
 * requeue gave up on it, so the event is not a new request.
 */
export function takeRequeue(
  store: TrackerIo,
  pull: PullTarget,
  currentHead?: string | null,
): boolean {
  const text = store.read(recordPath(store, pull))
  if (text === undefined || text === '') return false
  clearRequeue(store, pull)
  try {
    const { at, head } = JSON.parse(text) as { at: string; head: string | null }
    if (head !== null && currentHead != null && head === currentHead) return false
    return store.now().getTime() - Date.parse(at) <= REQUEUE_RECORD_MAX_AGE_MS
  } catch {
    return false
  }
}

/** A lost claim can retry on the same head. Withdraw the record if restoring the label fails. */
export function recordClaimRetry(store: TrackerIo, pull: PullTarget) {
  writeRequeue(store, pull, null)
  return () => clearRequeue(store, pull)
}
