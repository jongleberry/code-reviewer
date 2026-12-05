import { join } from 'node:path'

import { foldRows, readRows } from '../tracker/store.mts'
import type { TrackerIo, TrackerRow } from '../tracker/types.mts'
import { completedHead } from './complete-file.mts'
import type { EarlierReview } from './earlier-file.mts'
import { parseReviewInput } from './finding.mts'

const SHA_RE = /^[0-9a-f]{40}$/u

function whole(io: TrackerIo, row: TrackerRow): EarlierReview | undefined {
  const dir = row.runDir as string
  if (completedHead((path) => io.read(path), dir) !== row.head) return undefined
  const text = io.read(join(dir, 'review.json'))
  if (text === undefined || io.read(join(dir, 'verifier.json')) === undefined) return undefined
  try {
    const { findings, questions } = parseReviewInput(JSON.parse(text))
    return { sha: row.head, runDir: dir, verdict: row.verdict, findings, questions }
  } catch {
    return undefined
  }
}

/**
 * When the run that this machine last posted for `head` started, read from the unfolded rows: a
 * later held or failed run of the same head replaces the folded row, but not the fact that it was
 * posted. A `posted` row that does not know its start time takes the one of the run it follows; with none, the head cannot be ordered and nothing is returned.
 */
function lastPostedStart(rows: readonly TrackerRow[], head: string): string | undefined {
  const started = new Map<string, string | null>()
  let last: string | undefined
  for (const row of rows) {
    if (row.state !== 'posted') {
      started.set(row.head, row.startedAt)
      continue
    }
    if (row.head !== head) continue
    // A posted row with no start of its own and no run before it (a carried approval) cannot be
    // ordered; never let an empty time act as a lower bound.
    const at = row.startedAt ?? started.get(row.head) ?? undefined
    last = at === undefined || at === '' ? undefined : at
  }
  return last
}

/**
 * The newest review this machine finished of an earlier head of the pull request and never
 * posted, read back from its run directory. A run that failed partway, hit the cost ceiling or
 * was interrupted left no completion mark and never qualifies; a failed row that did finish its
 * review (the head moved before the post) does. With `after`, the head of the pull request's posted
 * review, only a review whose run started after the last time this machine posted that head qualifies,
 * including a later run on that same head (`run --force`) that was held or failed after finishing; a
 * posted review this machine's tracker has no row for cannot be ordered, so none is taken.
 */
export function unpostedReview(
  io: TrackerIo,
  at: { repo: string; pr: number; headSha: string; out: string; after?: string },
): EarlierReview | undefined {
  const repo = at.repo.toLowerCase()
  const raw = readRows(io).rows.filter((row) => row.repo.toLowerCase() === repo && row.pr === at.pr)
  const since = at.after === undefined ? undefined : lastPostedStart(raw, at.after)
  if (at.after !== undefined && since === undefined) return undefined
  const rows = foldRows(raw)
    .filter((row) => since === undefined || (row.startedAt ?? '') > since)
    .filter((row) => row.state === 'reviewed' || row.state === 'failed')
    .filter((row) => row.head !== at.headSha && SHA_RE.test(row.head))
    .filter((row) => row.runDir !== null && row.runDir !== at.out)
    .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))
  for (const row of rows) {
    const found = whole(io, row)
    if (found !== undefined) return found
  }
  return undefined
}

/**
 * The run directory of this machine's unposted review of exactly this head, left by a held run or a
 * manual `review`, found among already folded tracker rows; undefined when there is none or its
 * review file is gone or unreadable. An unreadable file leaves the entry as not held, so one
 * entry's read failure never ends a listing of the others.
 */
export function heldReviewIn(
  rows: readonly TrackerRow[],
  io: TrackerIo,
  at: { repo: string; pr: number; headSha: string },
): string | undefined {
  const repo = at.repo.toLowerCase()
  const row = rows.find(
    (candidate) =>
      candidate.repo.toLowerCase() === repo &&
      candidate.pr === at.pr &&
      candidate.head === at.headSha &&
      candidate.state === 'reviewed',
  )
  const dir = row?.runDir
  if (dir === null || dir === undefined) return undefined
  try {
    return io.read(join(dir, 'review.json')) === undefined ? undefined : dir
  } catch {
    return undefined
  }
}

/** The same lookup, reading and folding the tracker itself. */
export function heldReview(
  io: TrackerIo,
  at: { repo: string; pr: number; headSha: string },
): string | undefined {
  return heldReviewIn(foldRows(readRows(io).rows), io, at)
}

const BASE_SHA = /"baseSha"\s*:\s*"([0-9a-f]{40})"/u

/**
 * The base tip the posted review of `headSha` used, read from the `context.json` of the run this
 * machine last posted for that head. A later run in the same directory (a held or forced rerun of
 * the head) rewrote that file, so any later row of the directory makes the base unknown; so do a
 * review posted from another machine, a run directory that is gone and an unreadable file. The
 * base is then unknown, never assumed.
 */
export function reviewedBase(
  io: TrackerIo,
  at: { repo: string; pr: number; headSha: string },
): string | undefined {
  const repo = at.repo.toLowerCase()
  const rows = readRows(io).rows.filter(
    (row) => row.repo.toLowerCase() === repo && row.pr === at.pr && row.head === at.headSha,
  )
  const last = rows.findLastIndex((row) => row.state === 'posted' && row.runDir !== null)
  const dir = rows[last]?.runDir
  if (dir === null || dir === undefined) return undefined
  if (rows.slice(last + 1).some((row) => row.runDir === dir)) return undefined
  const text = io.read(join(dir, 'context.json'))
  return text === undefined ? undefined : BASE_SHA.exec(text)?.[1]
}
