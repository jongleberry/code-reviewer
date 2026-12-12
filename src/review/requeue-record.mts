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

/** Records a local request, optionally naming the head the reviewer gave up on. */
export function writeRequeue(
  store: TrackerIo,
  pull: PullTarget,
  headSha: string | null | undefined,
  source?: 'login',
) {
  const record = { head: headSha ?? null, at: store.now().toISOString(), source }
  store.write(recordPath(store, pull), JSON.stringify(record))
}

/** Forgets the record, as when the label step it announced failed. */
export function clearRequeue(store: TrackerIo, pull: PullTarget) {
  store.write(recordPath(store, pull), '')
}

// Only final-review request uses the login. A different sender must leave an
// abort --requeue record for the reviewer's own event, even in the same poll.
export function consumeLoginRequest(store: TrackerIo, pull: PullTarget): void {
  const text = store.read(recordPath(store, pull))
  if (!text) return
  let record: { source?: string } | null
  try {
    record = JSON.parse(text) as { source?: string } | null
  } catch {
    return
  }
  if (record?.source === 'login') clearRequeue(store, pull)
}

/**
 * Consume a local requeue once. A fresh record vetoes the head it gave up on.
 * Without a fresh record, wait can still check the request but cannot assume auto-posting.
 */
export function takeRequeue(
  store: TrackerIo,
  pull: PullTarget,
  currentHead?: string | null,
  missing: false | 'hold' = false,
): boolean | 'hold' {
  const text = store.read(recordPath(store, pull))
  if (text === undefined || text === '') return missing
  clearRequeue(store, pull)
  try {
    const { at, head } = JSON.parse(text) as { at: string; head: string | null }
    if (!(store.now().getTime() - Date.parse(at) <= REQUEUE_RECORD_MAX_AGE_MS)) return missing
    return head === null || currentHead == null || head !== currentHead
  } catch {
    return missing
  }
}
