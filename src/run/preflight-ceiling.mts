import type { PullTarget } from '../review/index.mts'
import { CEILING_REACHED } from '../review/step-watch.mts'
import { foldRows, readRows } from '../tracker/store.mts'
import type { ReviewDeps } from '../cli/deps.mts'

/** The tracked reason a review of this head stopped at the cost ceiling; only `--force` retries it. */
export function stoppedAtCeiling(
  deps: ReviewDeps,
  pull: PullTarget,
  headSha: string,
): string | undefined {
  const row = foldRows(readRows(deps.tracker()).rows).find(
    (candidate) =>
      candidate.repo.toLowerCase() === pull.repo.toLowerCase() &&
      candidate.pr === pull.pr &&
      candidate.head === headSha &&
      candidate.state === 'failed' &&
      candidate.reason?.startsWith(CEILING_REACHED) === true,
  )
  return row?.reason ?? undefined
}
