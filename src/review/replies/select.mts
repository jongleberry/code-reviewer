import { buildFollowUpContext } from '../context.mts'
import type { PrConversation } from '../context-query.mts'
import type { Severity } from '../finding.mts'
import { fullReviewClearedHead, lastFullReviewAt, latestInstance } from '../last-review.mts'
import { DESCRIPTION_MARKER_RE, MARKER_RE } from '../markers.mts'
import type { Question } from '../question.mts'
import { VERDICTS, type Verdict } from '../render.mts'
import { isTrustedAuthor } from '../trust.mts'
import type { JudgedCandidate, StandingFinding } from './candidates.mts'
import { questionCandidates, questionThreads } from './question-threads.mts'
import {
  newReplies,
  replyCandidate,
  resolvedReplies,
  type AuthorReply,
  type Dropped,
  standingFinding,
  standingSeverity,
} from './thread-read.mts'

export const MAX_CANDIDATES = 10

/** Why a claimed fix is left unanswered. */
export const UNVERIFIED =
  'the reply claims a fix, and there is no diff since the review to check it against'

export type ReplyPlan = {
  headSha: string
  /**
   * The head the newest review covers. When it differs from `headSha` the head moved since that
   * review; see `headMoved`.
   */
  reviewedSha: string
  /** The newest review by this reviewer when the plan was read; a different one later means another run wrote. */
  reviewId: string
  author: string
  effort: string
  /** The verdict of the newest review of this head by this reviewer. */
  posted: Verdict
  questions: Question[]
  /** The question threads this reviewer posted for those questions, and whether each was already judged answered. */
  questionThreads: { thread: string; question: Question; answered: boolean }[]
  /** The description hash the reviewed review recorded; a reply never reads the description, so its verdict keeps this one. */
  descriptionHash?: string | undefined
  resolvedThreads: Set<string>
  dropped: Dropped[]
  standing: StandingFinding[]
  candidates: JudgedCandidate[]
  /** Threads with new replies that were not judged, each with why. */
  unjudged: { thread: string; why: string }[]
  /** Set only when the head moved: the files changed since the reviewed commit, capped, shown once to the judging call. */
  sinceFiles?: string[]
  /** Set only when the head moved: what was cut from the changed files and diffs to keep the prompt in its budget. */
  sinceCut?: string[]
  /** Incomplete threads can hide findings, so the verdict must stay unchanged. */
  unreadThreads: number
  /** Blockers someone else resolved that `standing` lacks. Nothing here says whether a later review checked them. */
  uncheckedBlockers: number
}

export type NoPlan = { noop: string; dropped?: Dropped[]; unjudged?: ReplyPlan['unjudged'] }

/** On a moved head only threads may change. A follow-up review gives the new verdict. */
export const headMoved = (plan: Pick<ReplyPlan, 'headSha' | 'reviewedSha'>): boolean =>
  plan.headSha !== plan.reviewedSha

/** The id of the newest review by this reviewer, of any kind; undefined when it has none. */
export function newestOwnReview(
  pull: PrConversation,
  trusted: ReadonlySet<string>,
): string | undefined {
  return pull.reviews.nodes.findLast((review) => isTrustedAuthor(review.author?.login, trusted))?.id
}

function verdictOf(raw: string | null): Verdict | undefined {
  return VERDICTS.find((verdict) => verdict === raw?.replace('-', ' '))
}

/**
 * Reassess the newest review using only replies since this reviewer last spoke.
 * On a moved head the caller adds the diff and only the threads may change.
 */
export function planReplies(
  pull: PrConversation,
  trusted: ReadonlySet<string>,
  /** Claimed fixes an earlier run could not check, by thread, for a head that has not moved. */
  unverified: (reviewedSha: string) => Record<string, AuthorReply[]> = () => ({}),
): ReplyPlan | NoPlan {
  const context = buildFollowUpContext(pull, trusted)
  const own = pull.reviews.nodes.filter((review) => isTrustedAuthor(review.author?.login, trusted))
  const newest = own.map((review) => MARKER_RE.exec(review.body)).findLast((m) => m !== null)
  if (newest === undefined && pull.reviews.pageInfo?.hasPreviousPage === true) {
    return {
      noop: 'this reviewer has no review among the newest reviews read; older ones were not read',
    }
  }
  if (newest === undefined || newest[2] === 'Skipped' || context.reviewedSha === null) {
    return { noop: 'this reviewer has no review of this pull request to re-assess' }
  }
  const posted = verdictOf(context.verdict)
  if (posted === undefined) return { noop: 'the last review carries a verdict this cannot read' }
  if (context.author === null) return { noop: 'the pull request author is unknown' }
  if (isTrustedAuthor(context.author, trusted)) {
    return { noop: "the pull request author is this reviewer's own identity" }
  }
  const instance = latestInstance(own, context.reviewedSha)
  const clearedByFullReview = fullReviewClearedHead(newest.input, context.headSha)
  const readUntil = lastFullReviewAt(own)
  const threads = new Map(pull.reviewThreads.nodes.map((thread) => [thread.id, thread]))
  const parked = context.headSha === context.reviewedSha ? unverified(context.reviewedSha) : {}
  const standing: StandingFinding[] = []
  const candidates: JudgedCandidate[] = []
  const read = resolvedReplies(pull, own, context.author, trusted, readUntil)
  const unjudged = [...read.incomplete]
  for (const prior of [...context.unresolved, ...read.findings]) {
    const thread = threads.get(String(prior.threadId))
    const severity = standingSeverity(thread, prior.severity as Severity, trusted)
    standing.push(standingFinding(prior, severity))
    if (thread === undefined) continue
    if (clearedByFullReview && (thread.isResolved || thread.isOutdated)) continue
    const replies =
      read.resolved.get(thread.id) ?? newReplies(thread, context.author, trusted, readUntil).replies
    if (replies.length === 0) continue
    if (JSON.stringify(parked[thread.id]) === JSON.stringify(replies)) {
      unjudged.push({ thread: thread.id, why: UNVERIFIED })
      continue
    }
    const { nodes, totalCount } = thread.comments
    if (totalCount !== undefined && totalCount > nodes.length) {
      unjudged.push({ thread: thread.id, why: 'the thread is longer than what was read' })
    } else if (candidates.length >= MAX_CANDIDATES) {
      unjudged.push({
        thread: thread.id,
        why: `more than ${MAX_CANDIDATES} threads have new replies`,
      })
    } else {
      candidates.push(replyCandidate(thread, prior, severity, replies))
    }
  }
  const asked = questionThreads(pull, own, context.priorQuestions, trusted)
  // No cutoff here: a full review is not given the author's replies on question threads.
  const more = questionCandidates(asked, context.author, trusted, candidates.length, MAX_CANDIDATES)
  candidates.push(...more.candidates)
  unjudged.push(...more.unjudged)
  // A question judged answered by an earlier run whose review never posted still lowers the
  // verdict; `replies` checks that with nothing to judge (see `reassess`).
  if (candidates.length === 0 && (unjudged.length > 0 || !asked.some((item) => item.answered)))
    return {
      noop: unjudged.length
        ? 'reply assessment incomplete'
        : 'no thread has a new reply by the pull request author',
      ...(unjudged.length ? { unjudged } : {}),
      ...(read.dropped.length ? { dropped: read.dropped } : {}),
    }
  return {
    headSha: context.headSha,
    reviewedSha: context.reviewedSha,
    reviewId: newestOwnReview(pull, trusted) as string,
    author: context.author,
    effort: String(context.effort),
    posted,
    questions: context.priorQuestions,
    questionThreads: asked.map(({ thread, question, answered }) => ({
      thread: thread.id,
      question,
      answered,
    })),
    descriptionHash: DESCRIPTION_MARKER_RE.exec(
      instance.map((review) => review.body).join('\n'),
    )?.[1],
    resolvedThreads: new Set(read.resolved.keys()),
    dropped: read.dropped,
    standing,
    candidates,
    unjudged,
    unreadThreads: (pull.reviewThreads.unread ?? 0) + read.incomplete.length,
    uncheckedBlockers: (context.resolvedBlockers ?? []).filter(
      (blocker) => !standing.some((item) => item.thread === blocker.threadId),
    ).length,
  }
}
