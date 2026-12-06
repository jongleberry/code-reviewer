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
  labeled: boolean
  /** True only when the newest review approved the current head and the label is on. */
  approved: boolean
  /** True when the newest review is a skip notice for the current head: nothing left to review. */
  skipped: boolean
}

/** Reports whether the latest review covers the current head, for merging agents. */
export async function reviewStatus(io: ReviewIo): Promise<ReviewStatus> {
  const [headSha, description, reviews, labeled, trusted] = await Promise.all([
    io.headSha(),
    io.descriptionHash(),
    io.listReviews(),
    io.hasApprovalLabel(),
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
    labeled,
    approved: current && labeled && verdict === 'Approve',
    skipped: current && verdict === 'Skipped',
  }
}
