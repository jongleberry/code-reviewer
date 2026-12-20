import type { PrConversation } from '../context-query.mts'
import { parseQuestionComment } from '../question.mts'
import { parseReplyMarker } from '../replies/marker.mts'
import { sameLogin } from '../replies/thread-read.mts'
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
 * carries a `settled` marker), so a follow-up review does not ask them again. A question asked
 * again has a newer thread, and only the newest thread of a question decides. The answer is the
 * pull request author's own text up to that reply, untrusted; the end of it is kept when cut. Past
 * ten questions the newest ten are kept.
 */
export function answeredQuestions(
  pull: PrConversation,
  trusted: ReadonlySet<string>,
): AnsweredQuestion[] {
  const newest = new Map<string, AnsweredQuestion | null>()
  for (const thread of pull.reviewThreads.nodes) {
    const [first, ...rest] = thread.comments.nodes
    if (first === undefined || !isTrustedAuthor(first.author?.login, trusted)) continue
    const asked = parseQuestionComment(first.body)
    if (asked === undefined) continue
    const settled = rest.findLastIndex((comment) => isTrustedAuthor(comment.author?.login, trusted))
    const last = rest[settled]
    const done = last !== undefined && parseReplyMarker(last.body)?.state === 'settled'
    const answer = rest
      .slice(0, Math.max(settled, 0))
      .filter((comment) => sameLogin(comment.author?.login, pull.author?.login ?? ''))
      .map((comment) => flat(comment.body))
      .join(' ')
    const cut = answer.length > ANSWER_CHARS ? `[cut] ${answer.slice(-ANSWER_CHARS)}` : answer
    // Delete first so a newer thread moves the question to the end.
    newest.delete(asked.question)
    newest.set(asked.question, done ? { ...asked, answer: cut } : null)
  }
  return [...newest.values()].flatMap((item) => (item === null ? [] : [item])).slice(-MAX_ANSWERED)
}
