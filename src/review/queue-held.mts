import { join } from 'node:path'

import { asRecord, readJson } from '../tracker/json.mts'
import { foldRows, readRows } from '../tracker/store.mts'
import type { TrackerIo } from '../tracker/types.mts'
import { heldReviewIn } from './earlier-lookup.mts'
import type { QueueEntry } from './queue.mts'
import { reasonLine, type IncompleteReason } from './run/incomplete.mts'
import { maskSecrets } from './secrets.mts'

/** The review-loop's record, in the run directory, that it covered the gap. */
export const COVERED_FILE = 'covered.md'

/** In `held`, when `held.json` cannot vouch for the draft: it may wait for a rule not listed. */
export const UNKNOWN_RULES = 'unknown-rules'

/** The hold and pillar gaps of the run in `runDir`, when it held for `incomplete`; else nothing. */
function gapsOf(
  io: TrackerIo,
  runDir: string,
): Pick<QueueEntry, 'incomplete' | 'held' | 'covered'> {
  const read = (name: string) => readJson((path) => io.read(path), join(runDir, name))
  const { rules, reviewId } = read('held.json')
  if (!Array.isArray(rules) || !rules.includes('incomplete')) return {}
  const { reasons = [] } = asRecord(read('report.json').incomplete) as {
    reasons?: IncompleteReason[]
  }
  // A record without an id, or with another draft's, was not written for this `review.json`.
  const ofDraft = typeof reviewId === 'string' && read('review.json').reviewId === reviewId
  return {
    incomplete: reasons.map((reason) => maskSecrets(reasonLine(reason))),
    held: [...rules.map(String), ...(ofDraft ? [] : [UNKNOWN_RULES])],
    ...(io.read(join(runDir, COVERED_FILE)) === undefined ? {} : { covered: true as const }),
  }
}

/**
 * Marks a requested entry `held` when this machine has an unposted review of exactly its head, so a
 * loop can tell it from a fresh request, and gives a `held`-labelled entry the `runDir` when this
 * machine holds it. The label is what other machines see; this local fact is what names the run
 * directory, and covers a hold from before the `held` label existed. An `incomplete` hold also
 * gets its gaps, for the loop to take over. An in-progress entry is left as it is.
 */
export function markHeld(entries: readonly QueueEntry[], io: TrackerIo): QueueEntry[] {
  const rows = foldRows(readRows(io).rows)
  return entries.map((entry) => {
    if (entry.state !== 'requested' && entry.state !== 'held') return entry
    const runDir = heldReviewIn(rows, io, {
      repo: entry.repo,
      pr: entry.pr,
      headSha: entry.headSha,
    })
    return runDir === undefined ? entry : { ...entry, state: 'held', runDir, ...gapsOf(io, runDir) }
  })
}
