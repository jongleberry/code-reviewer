import { realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readRows } from '../tracker/store.mts'

import type { ReviewDeps } from '../cli/deps.mts'

/**
 * Where a run keeps its files: the state directory outlives the temporary tree and a reboot. A
 * review under a changed description is keyed by the description's hash, and a description can be
 * restored on the same head, so it skips a directory a posted review already records and takes the
 * next `-2`, `-3`... The run resets its directory, and a posted review's report must stay.
 */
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
  const tracker = deps.tracker()
  const base = join(
    tracker.dir,
    'runs',
    repo.toLowerCase(),
    `${pr}-${headSha.slice(0, 12)}${suffix}`,
  )
  if (description === undefined) return base
  // Only a review of this head of this pull request can own one of its directories, so few paths
  // are resolved, however many reviews the machine has posted.
  const paths = readRows(tracker)
    .rows.filter(
      (row) =>
        row.repo.toLowerCase() === repo.toLowerCase() &&
        row.pr === pr &&
        row.head === headSha &&
        row.state === 'posted' &&
        row.runDir !== null,
    )
    .map((row) => row.runDir as string)
  const recorded = new Set([...new Set(paths)].map(sameDir))
  let dir = base
  for (let attempt = 2; recorded.has(sameDir(dir)); attempt += 1) dir = `${base}-${attempt}`
  return dir
}

/**
 * One spelling for a directory however it was reached: the tracker records an absolute path, and
 * the state directory may be relative or reached through a symlink. A directory that does not
 * exist holds no posted review's files, so its resolved path is enough.
 */
function sameDir(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    return resolve(path)
  }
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
