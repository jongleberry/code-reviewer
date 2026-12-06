import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'

/** Where a run keeps its files: the state directory outlives the temporary tree and a reboot. */
export function runDirFor(
  deps: ReviewDeps,
  repo: string,
  pr: number,
  headSha: string,
  /** A review of this head under a changed description: its own directory, so the earlier review's stays. */
  description?: string,
): string {
  const suffix = description === undefined ? '' : `-d${description.slice(0, 8)}`
  return join(
    deps.tracker().dir,
    'runs',
    repo.toLowerCase(),
    `${pr}-${headSha.slice(0, 12)}${suffix}`,
  )
}
