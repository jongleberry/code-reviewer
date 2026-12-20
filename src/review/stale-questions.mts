import type { PrConversation } from './context-query.mts'
import type { Question, StandingQuestion } from './question.mts'
import { ID_MARKER_RE } from './markers.mts'
import { parseQuestionComment } from './question.mts'
import { isTrustedAuthor } from './trust.mts'

/**
 * The open question threads of an earlier review that a new review replaces: its own thread for a
 * question it asks again, or no thread for one it dropped. A question the review only carries
 * forward (`standing`) keeps its thread, which is where the author answers it. Only this
 * reviewer's own question threads count, and a thread of the new review (the review that carries
 * `landedReviewId`) is never one.
 */
export function staleQuestionThreads(
  pull: PrConversation,
  trusted: ReadonlySet<string>,
  questions: readonly (Question & StandingQuestion)[],
  landedReviewId: string,
): string[] {
  const landed = new Set(
    pull.reviews.nodes
      .filter((review) => ID_MARKER_RE.exec(review.body)?.[1] === landedReviewId)
      .map((review) => review.id),
  )
  const carried = new Set(
    questions.filter((item) => item.standing === true).map((item) => item.question),
  )
  return pull.reviewThreads.nodes.flatMap((thread) => {
    const first = thread.comments.nodes[0]
    if (thread.isResolved || first === undefined) return []
    if (!isTrustedAuthor(first.author?.login, trusted)) return []
    if (landed.has(first.pullRequestReview?.id ?? '')) return []
    const asked = parseQuestionComment(first.body)
    return asked === undefined || carried.has(asked.question) ? [] : [thread.id]
  })
}
