import { isMarkedReview, priorFinding, type PriorFinding } from '../context.mts'
import type { PrConversation, PrReview, ReviewThread } from '../context-query.mts'
import { repliesGiven } from '../context/thread-replies.mts'
import { SEVERITIES, type Severity } from '../finding.mts'
import { isTrustedAuthor } from '../trust.mts'
import type { ReplyCandidate, StandingFinding } from './candidates.mts'
import { pathMentions } from './mentions.mts'
import { parseReplyMarker } from './marker.mts'

/** Replies shown for each thread: the call stays small. */
export const MAX_REPLIES = 5
const FINDING_CHARS = 2000
const REPLY_CHARS = 1500

/** One of the author's new replies, flattened and cut; untrusted. */
export type AuthorReply = {
  url?: string | undefined
  text: string
  /** The file paths the whole reply names, read before the cut; used to pick diffs, never shown to the call. */
  mentions?: string[]
}

const rank = (severity: Severity) => SEVERITIES.indexOf(severity)

function flat(text: string, max: number): string {
  const clean = text
    .replaceAll(/<!--[\s\S]*?-->/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
  return clean.length > max ? `${clean.slice(0, max)} [cut]` : clean
}

export const sameLogin = (a: string | undefined, b: string): boolean =>
  a !== undefined && a.toLowerCase().replace(/\[bot\]$/u, '') === b.toLowerCase()

/** An earlier finding still open, at the severity it stands at now. */
export function standingFinding(prior: PriorFinding, severity: Severity): StandingFinding {
  return {
    thread: prior.threadId,
    severity,
    pillar: prior.pillar,
    title: prior.title,
    ...(prior.body === undefined ? {} : { body: prior.body }),
    path: prior.path,
    line: prior.line,
  }
}

/** An open finding with the author's new replies, as the judging call reads it. */
export function replyCandidate(
  thread: ReviewThread,
  prior: PriorFinding,
  severity: Severity,
  replies: AuthorReply[],
): ReplyCandidate {
  const body = thread.comments.nodes
    .slice(0, 1)
    .map((first) => first.body)
    .join('')
  return {
    thread: thread.id,
    severity,
    pillar: prior.pillar,
    title: prior.title,
    path: prior.path,
    line: prior.line,
    finding: flat(body, FINDING_CHARS),
    mentions: pathMentions(body),
    replies,
  }
}

/** The severity this reviewer's last downgrade marker in the thread left, when it is below the posted one. */
export function standingSeverity(
  thread: ReviewThread | undefined,
  posted: Severity,
  trusted: ReadonlySet<string>,
): Severity {
  const lowered = (thread?.comments.nodes ?? [])
    .slice(1)
    .filter((comment) => isTrustedAuthor(comment.author?.login, trusted))
    .map((comment) => parseReplyMarker(comment.body))
    .findLast((marker) => marker?.state === 'downgraded')
  return lowered?.severity !== undefined && rank(lowered.severity) > rank(posted)
    ? lowered.severity
    : posted
}

/**
 * The author's replies after this reviewer last spoke in the thread, oldest first. A review usually
 * adds no comment to the thread, so a reply no later than `readUntil`, when the newest full review
 * was submitted, is not new either: that review judged the code again after it. A reply past those a
 * review is given stays new.
 */
export function newReplies(
  thread: ReviewThread,
  author: string,
  trusted: ReadonlySet<string>,
  readUntil: string | undefined,
  eligible = true,
): { replies: AuthorReply[]; ignored: number } {
  const { nodes } = thread.comments
  const lastOwn = nodes.findLastIndex((comment) => isTrustedAuthor(comment.author?.login, trusted))
  const given = new Set(repliesGiven(thread, trusted))
  const fresh = nodes
    .slice(Math.max(lastOwn, 0) + 1)
    .filter((comment) => comment.isMinimized !== true)
    .filter(
      (comment) =>
        readUntil === undefined ||
        !given.has(comment) ||
        (comment.publishedAt ?? comment.createdAt) > readUntil,
    )
  const byAuthor = eligible
    ? fresh.filter((comment) => sameLogin(comment.author?.login, author))
    : []
  const replies = byAuthor.slice(-MAX_REPLIES).map((comment) => ({
    url: comment.url,
    text: flat(comment.body, REPLY_CHARS),
    mentions: pathMentions(comment.body),
  }))
  return { replies, ignored: fresh.length - byAuthor.length }
}

export type Dropped = { thread: string; why: string }

/** Only fresh replies are judged. An explicit open judgment still counts toward the verdict. */
export function resolvedReplies(
  pull: PrConversation,
  own: PrReview[],
  author: string,
  trusted: ReadonlySet<string>,
  readUntil: string | undefined,
) {
  const dropped: Dropped[] = []
  const incomplete: { thread: string; why: string }[] = []
  const loaded = new Set(pull.reviews.nodes.map((review) => review.id))
  const reviews = own.filter(isMarkedReview)
  const reviewedAt = reviews.at(-1)?.submittedAt
  const marked = new Set(reviews.map((review) => review.id))
  const resolved = new Map<string, AuthorReply[]>()
  const findings: PriorFinding[] = []
  for (const thread of pull.reviewThreads.nodes) {
    if (!thread.isResolved) continue
    const first = thread.comments.nodes[0]
    const parent = first?.pullRequestReview?.id
    const truncated = (thread.comments.totalCount ?? 0) > thread.comments.nodes.length
    const missing =
      parent !== undefined && !loaded.has(parent) && isTrustedAuthor(first?.author?.login, trusted)
    const finding =
      first && (missing || marked.has(parent ?? '')) && first.isMinimized !== true
        ? priorFinding(thread, first.body, trusted)
        : undefined
    const { replies, ignored } = newReplies(
      thread,
      author,
      trusted,
      // An unread originating review can hide a blocker, whenever the author replied.
      missing ? undefined : readUntil,
      finding !== undefined,
    )
    for (let i = 0; i < ignored; i++) {
      dropped.push({ thread: thread.id, why: 'reply on a resolved thread ignored' })
    }
    if (finding && (truncated || (missing && replies.length > 0))) {
      incomplete.push({
        thread: thread.id,
        why: truncated
          ? 'the thread is longer than what was read'
          : 'the originating review was not read',
      })
      continue
    }
    // GitHub can still show the thread as resolved after we answered "Still open".
    const lastOwn = thread.comments.nodes.findLast((comment) =>
      isTrustedAuthor(comment.author?.login, trusted),
    )
    const stillOpen =
      lastOwn !== undefined &&
      parseReplyMarker(lastOwn.body)?.state === 'open' &&
      (!reviewedAt || lastOwn.createdAt >= reviewedAt)
    if (!missing && finding !== undefined && (replies.length > 0 || stillOpen)) {
      findings.push(finding)
      resolved.set(thread.id, replies)
    }
  }
  return { findings, dropped, resolved, incomplete }
}
