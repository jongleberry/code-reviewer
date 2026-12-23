import { joinAll } from '../join-all.mts'
import { describeCheck, type CheckState } from './check-read.mts'
import type { ReviewIo } from './github.mts'
import { descriptionChangedSince, MARKER_RE } from './markers.mts'
import { isTrustedAuthor } from './trust.mts'

export type ReviewStatus = {
  headSha: string
  reviewedSha: string | null
  verdict: string | null
  effort: string | null
  current: boolean
  /** The newest review covers the head but recorded a description hash that is no longer the description's. A requested review of the head is then not answered with the old one. */
  descriptionChanged: boolean
  /** Hash of the title and description now. */
  description: string
  /** True when the newest review is a skip notice for the current head; `settle` says whether it stands. */
  skipped: boolean
}

/** Reports whether the latest review covers the current head, from its trusted marker. */
export async function reviewStatus(io: ReviewIo): Promise<ReviewStatus> {
  const [headSha, description, reviews, trusted] = await joinAll([
    io.headSha(),
    io.descriptionHash(),
    io.listReviews(),
    io.trustedAuthors(),
  ])
  const latest = reviews
    .filter((review) => isTrustedAuthor(review.author, trusted))
    .flatMap((review) => {
      const match = MARKER_RE.exec(review.body)
      return match === null ? [] : [{ match, body: review.body }]
    })
    .at(-1)
  const reviewedSha = latest?.match[1] ?? null
  const verdict = latest?.match[2] ?? null
  const current = reviewedSha === headSha
  return {
    headSha,
    reviewedSha,
    verdict,
    effort: latest?.match[3] ?? null,
    current,
    description,
    descriptionChanged: current && descriptionChangedSince(latest?.body, description),
    skipped: current && verdict === 'Skipped',
  }
}

/** Whether a check read can settle `status`: only a review of the current head has a check to read. */
export const needsCheck = (status: ReviewStatus): boolean =>
  status.current && (status.verdict === 'Approve' || status.skipped)

/**
 * The final answer for merging agents. The verdict comes from the trusted marker; the check only
 * says that posting finished at this head and was not superseded by a later claim, so approval
 * needs the check completed with `success`. A skip stands on `skipped`, or `success` as a commit
 * status. An unreadable check settles nothing.
 */
export function settle(
  status: ReviewStatus,
  check: CheckState,
): { check: string; approved: boolean; skipped: boolean } {
  const done = check.kind === 'completed' ? check.conclusion : undefined
  return {
    check: describeCheck(check),
    approved: status.current && status.verdict === 'Approve' && done === 'success',
    skipped: status.skipped && (done === 'skipped' || done === 'success'),
  }
}
