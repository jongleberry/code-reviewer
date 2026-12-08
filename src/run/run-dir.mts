import { join } from 'node:path'
import { readRows } from '../tracker/store.mts'

import type { ReviewDeps } from '../cli/deps.mts'

/** Where a run keeps its files: the state directory outlives the temporary tree and a reboot. */
export function runDirFor(
  deps: ReviewDeps,
  repo: string,
  pr: number,
  headSha: string,
  /** A review of this head under a changed description: its own directory, so the earlier review's stays. */
  description?: string,
  /** A review of this head again though its marker stands (its check never finished): a fresh directory, so the posted review's files stay. */
  rerun?: string,
): string {
  const suffix = `${description === undefined ? '' : `-d${description.slice(0, 8)}`}${rerun === undefined ? '' : `-r${rerun}`}`
  return join(
    deps.tracker().dir,
    'runs',
    repo.toLowerCase(),
    `${pr}-${headSha.slice(0, 12)}${suffix}`,
  )
}

/**
 * The run directory of the newest review of `headSha` posted from this machine, from the tracker;
 * the head's usual directory when none is recorded. A review of the same head under a changed
 * description has its own directory, so the head alone does not name the review a reply answers.
 */
export function postedRunDirFor(
  deps: ReviewDeps,
  repo: string,
  pr: number,
  headSha: string,
): string {
  const tracker = deps.tracker()
  const posted = readRows(tracker).rows.findLast(
    (row) =>
      row.repo.toLowerCase() === repo.toLowerCase() &&
      row.pr === pr &&
      row.head === headSha &&
      row.state === 'posted' &&
      row.runDir !== null,
  )
  return posted?.runDir ?? runDirFor(deps, repo, pr, headSha)
}
