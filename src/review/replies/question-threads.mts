import { isMarkedReview } from '../context.mts'
import type { PrConversation, PrReview, ReviewThread } from '../context-query.mts'
import { parseQuestionComment, type Question } from '../question.mts'
import { isTrustedAuthor } from '../trust.mts'
import type { QuestionCandidate } from './candidates.mts'
import { parseReplyMarker } from './marker.mts'
import { newReplies } from './thread-read.mts'

/** An author question this reviewer posted as a thread, tied to the question its review body lists. */
export type QuestionThread = {
  thread: ReviewThread
  question: Question
  /** This reviewer already judged it answered in an earlier run. */
  answered: boolean
}

/**
 * The question threads of this reviewer's marked reviews that match an author question the newest
 * review lists. A look-alike comment by anyone else, or a question the review no longer lists, is
 * not one: only the trusted identity's own first comment counts. When a question has several
 * threads, the newest one stands for it.
 */
export function questionThreads(
  pull: PrConversation,
  own: readonly PrReview[],
  questions: readonly Question[],
  trusted: ReadonlySet<string>,
): QuestionThread[] {
  const marked = new Set(own.filter(isMarkedReview).map((review) => review.id))
  const every = pull.reviewThreads.nodes.flatMap((thread): QuestionThread[] => {
    const first = thread.comments.nodes[0]
    if (first === undefined || first.isMinimized === true) return []
    if (!isTrustedAuthor(first.author?.login, trusted)) return []
    if (!marked.has(first.pullRequestReview?.id ?? '')) return []
    const asked = parseQuestionComment(first.body)
    const question = questions.find(
      (item) => item.askOf === 'author' && item.question === asked?.question,
    )
    if (question === undefined) return []
    // The tail is read only on a thread longer than the first page, where it cannot hold the question.
    const { nodes, totalCount } = thread.comments
    const tail = (totalCount ?? nodes.length) > nodes.length ? (thread.tail?.nodes ?? []) : []
    const lastOwn = [...nodes.slice(1), ...tail].findLast((comment) =>
      isTrustedAuthor(comment.author?.login, trusted),
    )
    return [
      {
        thread,
        question,
        answered: parseReplyMarker(lastOwn?.body ?? '')?.state === 'settled',
      },
    ]
  })
  // A question asked again has a newer thread; only that one decides its state.
  return [...new Map(every.map((item) => [item.question.question, item])).values()]
}

/**
 * The question threads with a new reply by the author, up to `limit` less the `taken` ones; a thread longer than
 * what was read, or past the cap, is listed with why it was not judged. A question already judged
 * answered is not judged again.
 */
export function questionCandidates(
  asked: readonly QuestionThread[],
  author: string,
  trusted: ReadonlySet<string>,
  readUntil: string | undefined,
  taken: number,
  limit: number,
): { candidates: QuestionCandidate[]; unjudged: { thread: string; why: string }[] } {
  const candidates: QuestionCandidate[] = []
  const unjudged: { thread: string; why: string }[] = []
  for (const { thread, question, answered } of asked) {
    if (answered) continue
    const { replies } = newReplies(thread, author, trusted, readUntil)
    if (replies.length === 0) continue
    const { nodes, totalCount } = thread.comments
    if (totalCount !== undefined && totalCount > nodes.length) {
      unjudged.push({ thread: thread.id, why: 'the thread is longer than what was read' })
    } else if (taken + candidates.length >= limit) {
      unjudged.push({ thread: thread.id, why: `more than ${limit} threads have new replies` })
    } else {
      candidates.push({
        thread: thread.id,
        question: question.question,
        why: question.why,
        replies,
      })
    }
  }
  return { candidates, unjudged }
}
