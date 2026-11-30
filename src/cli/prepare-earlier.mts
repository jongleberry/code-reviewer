import { resolve } from 'node:path'

import type { PullTarget } from '../review/index.mts'
import { unpostedReview } from '../review/earlier-lookup.mts'
import type { PrepareOptions } from '../review/prepare.mts'
import type { ReviewDeps } from './deps.mts'

/**
 * The lookup `prepare` runs for this machine's unposted review: with no posted review, any
 * earlier head; with one (`after`), only a review newer than it. The tracker is opened only when
 * `prepare` asks.
 */
export function earlierFor(
  deps: ReviewDeps,
  target: () => PullTarget,
  out: string,
): NonNullable<PrepareOptions['earlier']> {
  return (headSha, after) => {
    const { repo, pr } = target()
    return unpostedReview(deps.tracker(), {
      repo,
      pr,
      headSha,
      out: resolve(out),
      ...(after === undefined ? {} : { after }),
    })
  }
}
