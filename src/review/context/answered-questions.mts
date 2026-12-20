import type { PrConversation } from '../context-query.mts'
import { parseQuestionComment } from '../question.mts'
import { parseReplyMarker } from '../replies/marker.mts'
import { isTrustedAuthor } from '../trust.mts'

/** An author question that `replies` judged answered in its thread, with what the author wrote. */
export type AnsweredQuestion = { question: string; why: string; answer: string }

const ANSWER_CHARS = 300
const MAX_ANSWERED = 10

const flat = (text: string): string =>
  text
    .replaceAll(/<!--[\s\S]*?-->/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()

/**
 * The questions this reviewer posted as threads and judged answered (its last comment in the thread
 * carries a `settled` marker), so a follow-up review does not ask them again. The answer is the
 * author's own text, untrusted.
 */
export function answeredQuestions(
  pull: PrConversation,
  trusted: ReadonlySet<string>,
): AnsweredQuestion[] {
  return pull.reviewThreads.nodes
    .flatMap((thread): AnsweredQuestion[] => {
      const [first, ...rest] = thread.comments.nodes
      if (first === undefined || !isTrustedAuthor(first.author?.login, trusted)) return []
      const asked = parseQuestionComment(first.body)
      const lastOwn = rest.findLast((comment) => isTrustedAuthor(comment.author?.login, trusted))
      if (asked === undefined || parseReplyMarker(lastOwn?.body ?? '')?.state !== 'settled') {
        return []
      }
      const answer = rest
        .filter((comment) => !isTrustedAuthor(comment.author?.login, trusted))
        .map((comment) => flat(comment.body))
        .join(' ')
      const cut = answer.length > ANSWER_CHARS ? `${answer.slice(0, ANSWER_CHARS)} [cut]` : answer
      return [{ ...asked, answer: cut }]
    })
    .slice(0, MAX_ANSWERED)
}
