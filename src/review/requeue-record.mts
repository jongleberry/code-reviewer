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
  retry?: ClaimRetry,
) {
  const record = { head: headSha ?? null, at: store.now().toISOString(), retry }
  store.write(recordPath(store, pull), JSON.stringify(record))
}

/** Forgets the record, as when the label step it announced failed. */
export function clearRequeue(store: TrackerIo, pull: PullTarget) {
  store.write(recordPath(store, pull), '')
}

export type ClaimRetry = { hold?: boolean; focusPoints?: readonly string[] | undefined }
type RecordData = { head: string | null; at: string; retry?: ClaimRetry; offered?: boolean }

function readRecord(store: TrackerIo, pull: PullTarget): RecordData | undefined {
  const text = store.read(recordPath(store, pull))
  if (!text) return undefined
  try {
    return JSON.parse(text) as RecordData
  } catch {
    clearRequeue(store, pull)
    return undefined
  }
}

/** Consume the event once. Only the event expires. The request may still be queued. */
export function takeRequeue(
  store: TrackerIo,
  pull: PullTarget,
  currentHead?: string | null,
): boolean {
  const record = readRecord(store, pull)
  if (!record || record.offered) return false
  if (record.retry) {
    store.write(recordPath(store, pull), JSON.stringify({ ...record, offered: true }))
  } else clearRequeue(store, pull)
  return (
    store.now().getTime() - Date.parse(record.at) <= REQUEUE_RECORD_MAX_AGE_MS &&
    (record.head === null || record.head !== currentHead)
  )
}

export function writeAbortRequeue(
  store: TrackerIo,
  pull: PullTarget,
  head: string | null | undefined,
  retry?: ClaimRetry,
) {
  const previous = readRecord(store, pull)
  const options = retry ?? previous?.retry
  writeRequeue(store, pull, head, options?.hold || options?.focusPoints ? options : undefined)
  return () => store.write(recordPath(store, pull), previous?.retry ? JSON.stringify(previous) : '')
}

/** A restored request may retry on the same head. The caller withdraws it on add failure. */
export function claimRetryWriter(
  deps: { tracker(): TrackerIo },
  pull: PullTarget,
  options: ClaimRetry = {},
) {
  return () => {
    const { hold, focusPoints } = options
    const retry = hold || focusPoints ? options : undefined
    const store = deps.tracker()
    writeRequeue(store, pull, null, retry)
    return () => clearRequeue(store, pull)
  }
}

/** The bot replaces the original requester on the timeline, so reuse the resolved checks. */
export function readClaimOptions(store: TrackerIo, pull: PullTarget) {
  const record = readRecord(store, pull)
  if (!record?.retry) return undefined
  return {
    ...record.retry,
    finish() {
      if (readRecord(store, pull)?.at === record.at) clearRequeue(store, pull)
    },
  }
}
