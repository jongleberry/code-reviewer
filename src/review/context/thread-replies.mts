import type { ReviewThread } from '../context-query.mts'
import { isTrustedAuthor } from '../trust.mts'

/** One reply on a finding's thread: who wrote it and the start of it, untrusted. */
export type ThreadReply = { login: string; text: string }

/** How much of a reply is shown, to a review and to the reply judge alike: neither reads past the other. */
export const REPLY_CHARS = 1500
const MAX_REPLIES = 5

const byOthers = (thread: ReviewThread, trusted: ReadonlySet<string>) =>
  thread.comments.nodes
    .slice(1)
    .filter((comment) => !isTrustedAuthor(comment.author?.login, trusted))

/** The replies a review of the thread's finding is given: the first few, whoever wrote them. */
export const repliesGiven = (thread: ReviewThread, trusted: ReadonlySet<string>) =>
  byOthers(thread, trusted).slice(0, MAX_REPLIES)

/** The replies on a finding's thread from anyone but this reviewer, so a follow-up sees an acknowledgement. */
export function repliesOf(
  thread: ReviewThread,
  trusted: ReadonlySet<string>,
): { replies: ThreadReply[]; more: number } {
  const theirs = byOthers(thread, trusted)
  const total = Math.max(thread.comments.totalCount ?? 0, thread.comments.nodes.length) - 1
  const replies = repliesGiven(thread, trusted).map((comment) => {
    const flat = comment.body
      .replaceAll(/<!--[\s\S]*?-->/gu, '')
      .replaceAll(/\s+/gu, ' ')
      .trim()
    return {
      login: comment.author?.login ?? 'unknown author',
      text: flat.length > REPLY_CHARS ? `${flat.slice(0, REPLY_CHARS)} [cut]` : flat,
    }
  })
  return {
    replies,
    more: Math.max(0, total - replies.length - (thread.comments.nodes.length - 1 - theirs.length)),
  }
}
