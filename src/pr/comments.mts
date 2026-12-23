import type { Author, PrConversation, ReviewThread } from '../review/context-query.mts'
import { isTrustedAuthor, type TrustedAuthors } from '../review/trust.mts'

/** Something a person or bot wrote. `body` is untrusted: whoever can comment wrote it. */
export type Comment = {
  /** Null for a deleted account. */
  author: string | null
  bot: boolean
  /** Written by one of the reviewer's logins. */
  own: boolean
  /** Hidden on GitHub, as spam or outdated for example. */
  hidden: boolean
  /** When others could first see it, which for an inline comment is when its review was submitted. */
  postedAt: string
  url: string | null
  body: string
}

type Written = PrConversation['comments']['nodes'][number] & { publishedAt?: string | null }

export function writtenBy(author: Author, logins: TrustedAuthors) {
  return {
    author: author?.login ?? null,
    bot: author?.__typename === 'Bot',
    own: isTrustedAuthor(author?.login, logins),
  }
}

export function commentOf(comment: Written, logins: TrustedAuthors): Comment {
  return {
    ...writtenBy(comment.author, logins),
    hidden: comment.isMinimized === true,
    postedAt: comment.publishedAt ?? comment.createdAt,
    url: comment.url ?? null,
    body: comment.body,
  }
}

/** A thread's comments, oldest first, and how many in the middle of a long one were not read. */
export function threadComments(thread: ReviewThread, logins: TrustedAuthors) {
  const { nodes, totalCount = nodes.length } = thread.comments
  // The tail overlaps the first comments in a short thread.
  const behind = Math.max(0, totalCount - nodes.length)
  const tail = behind === 0 ? [] : (thread.tail?.nodes ?? []).slice(-behind)
  return {
    comments: [...nodes, ...tail].map((comment) => commentOf(comment, logins)),
    unread: behind - tail.length,
  }
}
