import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readRows } from '../tracker/store.mts'

import type { ReviewDeps } from '../cli/deps.mts'

/**
 * Where a run keeps its files: the state directory outlives the temporary tree and a reboot. A
 * review under a changed description is keyed by the description's hash; `reserveRunDir` then
 * takes a directory of its own under that name.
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
  return join(
    deps.tracker().dir,
    'runs',
    repo.toLowerCase(),
    `${pr}-${headSha.slice(0, 12)}${suffix}`,
  )
}

/**
 * Creates and returns the first of `base`, `base-2`, `base-3`... that does not exist yet. A
 * description can be restored on the same head, and two runs can review it at once, so a run never
 * reuses a directory: one that exists may hold a posted review's report and evidence, whatever the
 * tracker says yet and however its path was recorded. The parent is made first; a plain `mkdir` of
 * the name then fails with `EEXIST` for every run but the one that created it.
 */
export function reserveRunDir(base: string): string {
  mkdirSync(dirname(base), { recursive: true })
  for (let attempt = 1; ; attempt += 1) {
    const dir = attempt === 1 ? base : `${base}-${attempt}`
    try {
      mkdirSync(dir)
      return dir
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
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
