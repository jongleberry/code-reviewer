import { buildFollowUpContext, type PriorFinding } from '../context.mts'
import type { PrConversation } from '../context-query.mts'
import type { Severity } from '../finding.mts'
import { unreviewedFromBody } from '../header-lines.mts'
import { fullReviewClearedHead, latestInstance } from '../last-review.mts'
import { DESCRIPTION_MARKER_RE, MARKER_RE } from '../markers.mts'
import type { Question } from '../question.mts'
import type { Unreviewed } from '../unreviewed.mts'
import { VERDICTS, type Verdict } from '../render.mts'
import { isTrustedAuthor } from '../trust.mts'
import type { JudgedCandidate, StandingFinding } from './candidates.mts'
import { pathMentions } from './mentions.mts'
import { questionCandidates, questionThreads } from './question-threads.mts'
import {
  flat,
  FINDING_CHARS,
  newReplies,
  resolvedReplies,
  type Dropped,
  standingSeverity,
} from './thread-read.mts'

export const MAX_CANDIDATES = 10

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
  /** The unreviewed count the reviewed review stated; it keeps that review from turning Approve. */
  unreviewed?: Unreviewed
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
  const threads = new Map(pull.reviewThreads.nodes.map((thread) => [thread.id, thread]))
  const standing: StandingFinding[] = []
  const candidates: JudgedCandidate[] = []
  const read = resolvedReplies(pull, own, context.author, trusted)
  const unjudged = [...read.incomplete]
  for (const prior of [...context.unresolved, ...read.findings]) {
    const thread = threads.get(String(prior.threadId))
    const severity = standingSeverity(thread, prior.severity as Severity, trusted)
    standing.push(entry(prior, severity))
    if (thread === undefined) continue
    if (clearedByFullReview && (thread.isResolved || thread.isOutdated)) continue
    const replies =
      read.resolved.get(thread.id) ?? newReplies(thread, context.author, trusted).replies
    if (replies.length === 0) continue
    const { nodes, totalCount } = thread.comments
    if (totalCount !== undefined && totalCount > nodes.length) {
      unjudged.push({ thread: thread.id, why: 'the thread is longer than what was read' })
    } else if (candidates.length >= MAX_CANDIDATES) {
      unjudged.push({
        thread: thread.id,
        why: `more than ${MAX_CANDIDATES} threads have new replies`,
      })
    } else {
      candidates.push({
        thread: thread.id,
        severity,
        pillar: prior.pillar,
        title: prior.title,
        path: prior.path,
        line: prior.line,
        finding: nodes
          .slice(0, 1)
          .map((first) => flat(first.body, FINDING_CHARS))
          .join(''),
        mentions: pathMentions(
          nodes
            .slice(0, 1)
            .map((first) => first.body)
            .join(''),
        ),
        replies,
      })
    }
  }
  const asked = questionThreads(pull, own, context.priorQuestions, trusted)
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
    ...unreviewedFromBody(instance.map((review) => review.body).join('\n')),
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
  }
}

function entry(prior: PriorFinding, severity: Severity): StandingFinding {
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
