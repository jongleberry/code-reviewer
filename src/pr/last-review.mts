import type { RunTextCommand } from '../gh-cli/exec.mts'
import { fetchConversation, type PrConversation, type PrReview } from '../review/context-query.mts'
import type { PullTarget } from '../review/target.mts'
import { isTrustedAuthor } from '../review/trust.mts'
import { threadComments, type Comment } from './comments.mts'
import { resolvePull, type PullConfig } from './config.mts'
import type { MarkedFinding } from './markers.mts'
import type { ReviewFacts } from './review-format.mts'
import { resolveReviewer, type Reviewer, type ReviewerConfig } from './reviewer.mts'

/** A finding the reviewer posted, in any of its reviews. */
export type PostedFinding = MarkedFinding & {
  /** Null for a finding in the review body, which cannot be replied to or resolved. */
  threadId: string | null
  url: string | null
  reviewId: string
  /** Someone resolved the thread. It does not say the defect is gone; see `resolvedBy`. */
  resolved: boolean
  resolvedBy: string | null
  /** The line changed since. */
  outdated: boolean
  /** Oldest first, without the finding itself. */
  replies: Comment[]
  /** Replies in the middle of a long thread that were not read. */
  repliesUnread: number
}

export type PostedReview = ReviewFacts & {
  id: string
  url: string | null
  author: string
  /** GitHub's state: `APPROVED`, `CHANGES_REQUESTED`, `COMMENTED` or `DISMISSED`. */
  state: string
  submittedAt: string | null
  /** The posted text, hidden markers included. A review split over several posts is joined. */
  body: string
}

export type LastReview = {
  repo: string
  pr: number
  headSha: string
  /** The newest review of this reviewer; null when it has none. */
  review: PostedReview | null
  /** Every thread this reviewer started, whichever review it came from, then the findings in the last review's body. */
  findings: PostedFinding[]
  /** What a very long conversation left unread: the review or open findings may be missing. */
  unread: { reviews: boolean; threads: number }
}

function threadFindings(
  pull: PrConversation,
  own: readonly PrReview[],
  { logins, format }: Reviewer,
): PostedFinding[] {
  const ids = new Set(own.map((review) => review.id))
  return pull.reviewThreads.nodes.flatMap((thread) => {
    const first = thread.comments.nodes[0]
    const reviewId = first?.pullRequestReview?.id
    if (first === undefined || reviewId === undefined || !ids.has(reviewId)) return []
    const { comments, unread } = threadComments(thread, logins)
    return [
      {
        ...format.finding(first.body),
        threadId: thread.id,
        url: first.url ?? null,
        reviewId,
        path: thread.path,
        line: thread.line,
        resolved: thread.isResolved,
        resolvedBy: thread.resolvedBy?.login ?? null,
        outdated: thread.isOutdated,
        replies: comments.slice(1),
        repliesUnread: unread,
      },
    ]
  })
}

/** The last review and its findings, from a conversation that was already read. */
export function lastReviewFrom(
  pull: PrConversation,
  reviewer: Reviewer,
): Pick<LastReview, 'review' | 'findings' | 'unread'> {
  const { logins, format } = reviewer
  const own = pull.reviews.nodes.filter(
    (review): review is PrReview & { author: { login: string } } =>
      isTrustedAuthor(review.author?.login, logins) && format.owns(review),
  )
  const findings = threadFindings(pull, own, reviewer)
  const withThreads = new Set(findings.map((finding) => finding.reviewId))
  const read = (review: PrReview) => format.read(review, withThreads.has(review.id))
  const last = own.findLast((review) => read(review) !== undefined)
  const facts = last === undefined ? undefined : read(last)
  const unread = {
    reviews: last === undefined && pull.reviews.pageInfo?.hasPreviousPage === true,
    threads: pull.reviewThreads.unread ?? 0,
  }
  if (last === undefined || facts === undefined) return { review: null, findings, unread }
  const parts = format.parts(own, last)
  const inBody = parts.flatMap((part) =>
    format.bodyFindings(part.body).map((finding) => ({
      ...finding,
      threadId: null,
      url: part.url ?? null,
      reviewId: part.id,
      resolved: false,
      resolvedBy: null,
      outdated: false,
      replies: [],
      repliesUnread: 0,
    })),
  )
  const review = {
    ...facts,
    id: last.id,
    url: last.url ?? null,
    author: last.author.login,
    state: last.state,
    submittedAt: last.submittedAt,
    body: parts.map((part) => part.body).join('\n\n'),
  }
  return { review, findings: [...findings, ...inBody], unread }
}

/** The conversation with its resolved threads, back to the reviewer's last review. */
export function readConversation(
  target: PullTarget,
  gh: RunTextCommand,
  reviewer: Reviewer,
  comments?: number,
): Promise<PrConversation> {
  return fetchConversation(target, gh, {
    trusted: reviewer.logins,
    includeResolved: true,
    // A review that only posted inline findings is read with its threads, wherever the walk stops.
    isReview: (review) => reviewer.format.read(review, false) !== undefined,
    ...(comments === undefined ? {} : { comments }),
  })
}

/**
 * The reviewer's last review: the commit it judged, its verdict, and what became of every finding
 * the reviewer has posted.
 */
export async function getLastReview(
  config: PullConfig & { reviewer?: ReviewerConfig | undefined },
): Promise<LastReview> {
  const { target, gh } = resolvePull(config)
  const reviewer = await resolveReviewer(config.reviewer ?? {}, gh)
  const pull = await readConversation(target, gh, reviewer)
  return { ...target, headSha: pull.headRefOid, ...lastReviewFrom(pull, reviewer) }
}
