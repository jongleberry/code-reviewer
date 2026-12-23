import type { PageInfo, PrConversation, PrReview, ReviewThread } from './context-query.mts'
import { isUncheckedBlocker } from './context/unchecked-blocker.mts'
import { parseInlineHead } from './finding-head.mts'
import { MARKER_RE } from './markers.mts'
import { isTrustedAuthor } from './trust.mts'

/**
 * Older pages of threads walked back for open ones (`reviewThreads` cannot filter on `isResolved`
 * server-side): with the newest page, at most 600 threads are looked at. Past it the conversation is
 * reported as cut short, because an open thread may lie beyond.
 */
export const MAX_OLDER_THREAD_PAGES = 5
/**
 * Older pages of reviews walked back, and only until this reviewer's last real review and the review
 * of each of its threads turn up: the follow-up needs the first one's SHA, verdict and questions, and
 * a thread is known as a finding of ours by its review. With the newest page, at most 360 reviews.
 */
export const MAX_OLDER_REVIEW_PAGES = 5

export type Page<T> = { nodes: T[]; pageInfo: PageInfo }
/** Reads the page of `connection` before the cursor. */
export type ReadOlder = <T>(
  connection: 'reviews' | 'reviewThreads',
  before: string,
) => Promise<Page<T>>

/** An open thread: unresolved, with a first comment that is not hidden. */
function isOpen(thread: ReviewThread): boolean {
  const first = thread.comments.nodes[0]
  return !thread.isResolved && first !== undefined && first.isMinimized !== true
}

/** Whether a review is a real one of this reviewer, not a skip notice, by its marker. */
function isMarkedReal(review: PrReview): boolean {
  const marker = MARKER_RE.exec(review.body)
  return marker !== null && marker[2] !== 'Skipped'
}

export type WalkOptions = {
  /** The logins that post this reviewer's reviews. */
  trusted: ReadonlySet<string>
  /** Keep the resolved threads of older pages too. */
  includeResolved?: boolean
  /** Whether a review by a trusted login is a real review, where the walk may stop. Default: by this reviewer's marker. */
  isReview?: (review: PrReview) => boolean
}

/**
 * Adds to `pull` what lies beyond its newest pages, each walk bounded.
 *
 * Threads: older pages up to `MAX_OLDER_THREAD_PAGES` are walked and open threads kept. Reply assessment also needs
 * the resolved ones: a reply to judge, or a blocker resolved without one.
 * Reviews: older pages are read until a real review of that identity and the review of each kept
 * thread it started are found, up to `MAX_OLDER_REVIEW_PAGES`. A page needs the one before it
 * for its cursor, so the walks are sequential.
 */
export async function walkOlder(
  pull: PrConversation,
  older: ReadOlder,
  options: WalkOptions,
): Promise<void> {
  const { trusted, includeResolved = false, isReview = isMarkedReal } = options
  const { reviews, reviewThreads } = pull
  pull.olderSkipped =
    reviews.pageInfo?.hasPreviousPage === true || reviewThreads.pageInfo?.hasPreviousPage === true

  let threadsPage = reviewThreads.pageInfo
  let scanned = reviewThreads.nodes.length
  let kept: ReviewThread[] = []
  for (let pages = 0; pages < MAX_OLDER_THREAD_PAGES; pages += 1) {
    if (threadsPage?.hasPreviousPage !== true || !threadsPage.startCursor) break
    const page: Page<ReviewThread> = await older('reviewThreads', threadsPage.startCursor)
    kept = [
      ...page.nodes.filter((thread) => isOpen(thread) || (includeResolved && thread.isResolved)),
      ...kept,
    ]
    scanned += page.nodes.length
    threadsPage = page.pageInfo
  }
  const threadsLeft = threadsPage?.hasPreviousPage === true
  reviewThreads.nodes = [...kept, ...reviewThreads.nodes]
  reviewThreads.pageInfo = { hasPreviousPage: threadsLeft }
  const notReached = threadsLeft ? Math.max(1, (reviewThreads.totalCount ?? 0) - scanned) : 0
  reviewThreads.unread = notReached

  let reviewsPage = reviews.pageInfo
  const ownParents = reviewThreads.nodes.flatMap(({ comments: { nodes } }) =>
    isTrustedAuthor(nodes[0]?.author?.login, trusted)
      ? (nodes[0]?.pullRequestReview?.id ?? [])
      : [],
  )
  const complete = () => {
    const read = new Set(reviews.nodes.map((review) => review.id))
    return (
      reviews.nodes.some(
        (review) => isTrustedAuthor(review.author?.login, trusted) && isReview(review),
      ) && ownParents.every((id) => read.has(id))
    )
  }
  for (let pages = 0; pages < MAX_OLDER_REVIEW_PAGES && !complete(); pages += 1) {
    if (reviewsPage?.hasPreviousPage !== true || !reviewsPage.startCursor) break
    const page: Page<PrReview> = await older('reviews', reviewsPage.startCursor)
    reviews.nodes = [...page.nodes, ...reviews.nodes]
    reviewsPage = page.pageInfo
  }
  reviews.pageInfo = { hasPreviousPage: reviewsPage?.hasPreviousPage === true }

  // An open thread whose review was not read cannot be told from this reviewer's own finding, and
  // the follow-up drops it, as it does a blocker to recheck; count it as unread so the loss is
  // signalled, not silent.
  const loaded = new Set(reviews.nodes.map((review) => review.id))
  const orphaned = reviewThreads.nodes.filter((thread) => {
    const first = thread.comments.nodes[0]
    const parent = first?.pullRequestReview?.id
    if (first === undefined || parent === undefined || loaded.has(parent)) return false
    if (isOpen(thread)) return true
    const severity = parseInlineHead(first.body)?.severity ?? ''
    return (
      isTrustedAuthor(first.author?.login, trusted) && isUncheckedBlocker(thread, severity, trusted)
    )
  }).length
  reviewThreads.unread = notReached + orphaned
}
