import { createHash } from 'node:crypto'

import type { Standing } from '../render.mts'
import type { Question } from '../question.mts'
import { EFFORTS, DEFAULT_EFFORT, type Finding, type ReviewInput } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import { deriveVerdict, type Verdict } from '../render.mts'
import type { Judgment } from './judge.mts'
import type { StandingFinding } from './candidates.mts'
import { headMoved, type ReplyPlan } from './select.mts'

const STRICTNESS: readonly Verdict[] = ['Approve', 'Comment', 'Request Changes']

export const asFinding = (item: StandingFinding): Finding & Standing => ({
  // The pillar and title come from the head of this reviewer's own earlier comment.
  pillar: item.pillar as Pillar,
  severity: item.severity,
  title: item.title,
  body: item.body ?? 'Still open from the earlier review.',
  ...(item.path === null ? {} : { path: item.path }),
  ...(item.line === null ? {} : { line: item.line }),
  // A threaded finding is already in its thread; only a body finding is written into the body again.
  ...(item.thread === null ? {} : { standing: true as const }),
})

/**
 * The same replies judged the same way on the same head give the same id, so a repeated run cannot
 * post twice. The question threads already answered count too: a run that only posts the verdict
 * has no judgments, and two such runs for different questions of one head are different reviews.
 */
function reviewIdFor(plan: ReplyPlan, judgments: readonly Judgment[]): string {
  const basis = JSON.stringify([
    plan.headSha,
    judgments.map(({ thread, outcome, severity }) => [thread, outcome, severity]),
    plan.questionThreads.filter((item) => item.answered).map((item) => item.thread),
  ])
  return `replies-${createHash('sha256').update(basis).digest('hex').slice(0, 32)}`
}

export type Reassessment = {
  before: Verdict
  after: Verdict
  /** The findings still open once the judgments are applied, at their severities then. */
  remaining: StandingFinding[]
  /** The author questions still open once the judgments are applied. */
  openQuestions: Question[]
  /** Why a changed verdict is not applied; undefined when it may be, or when it did not change. */
  refused?: string
  /**
   * Why the verdict is kept at a head that moved since the review. It is expected, not a refusal:
   * nobody has to act on it.
   */
  keptForMovedHead?: string
  /** True when the new verdict is strictly less strict than the posted one and may be posted. */
  changes: boolean
}

/**
 * Derives the verdict again from the findings that remain, with the verifier's rules
 * (`deriveVerdict`). Only lower the posted verdict when the original findings explain it,
 * including a high finding that caused Comment under the previous policy.
 */
export function reassess(plan: ReplyPlan, judgments: readonly Judgment[]): Reassessment {
  const byThread = new Map(judgments.map((judgment) => [judgment.thread, judgment]))
  const remaining = plan.standing.flatMap((item): StandingFinding[] => {
    const judged = item.thread === null ? undefined : byThread.get(item.thread)
    if (judged?.outcome === 'settled') return []
    return [judged?.outcome === 'downgraded' ? { ...item, severity: judged.severity } : item]
  })
  // A question answered in an earlier run, or judged answered now, no longer gives Comment.
  const answered = new Set(
    plan.questionThreads
      .filter((item) => item.answered || byThread.get(item.thread)?.outcome === 'settled')
      .map((item) => item.question.question),
  )
  const openQuestions = plan.questions.filter((item) => !answered.has(item.question))
  const unread =
    plan.unreadThreads > 0
      ? `${plan.unreadThreads} review threads were not fully read, so the verdict is kept`
      : undefined
  if (headMoved(plan)) {
    // The commits since the review were not reviewed as a whole, so no verdict, approval or label
    // may follow from replies about them; the threads alone are answered.
    return {
      before: plan.posted,
      after: plan.posted,
      remaining,
      openQuestions,
      changes: false,
      keptForMovedHead: `the head moved since the review (${plan.reviewedSha.slice(0, 12)}), so only a follow-up review gives a verdict on the new head`,
      // Unread threads still need a person, whether or not the head moved.
      ...(unread === undefined ? {} : { refused: unread }),
    }
  }
  if (unread !== undefined) {
    // An unread thread may hold an open finding of this reviewer that `standing` lacks, so the
    // verdict derived from `standing` could be too lenient; the threads alone are answered.
    return {
      before: plan.posted,
      after: plan.posted,
      remaining,
      openQuestions,
      changes: false,
      refused: unread,
    }
  }
  const original = deriveVerdict(plan.standing.map(asFinding), plan.questions)
  // Product questions also gave Comment under the old policy. A high alone must explain it.
  const legacyHigh =
    plan.posted === 'Comment' &&
    original === 'Approve' &&
    plan.questions.length === 0 &&
    plan.standing.some((item) => item.severity === 'high')
  const before = legacyHigh ? plan.posted : original
  const after = deriveVerdict(remaining.map(asFinding), openQuestions)
  const lower = (verdict: Verdict) => STRICTNESS.indexOf(verdict) < STRICTNESS.indexOf(plan.posted)
  const base = { before, after, remaining, openQuestions }
  if (!lower(after)) return { ...base, changes: false }
  if (before !== plan.posted) {
    return {
      ...base,
      changes: false,
      refused: `the findings still open give ${before}, not the posted ${plan.posted}, so something outside them shaped that verdict; a full review should re-assess it`,
    }
  }
  // Only Request Changes can rest on a blocker; a posted Comment or Approve had none standing.
  if (plan.posted === 'Request Changes' && plan.uncheckedBlockers > 0) {
    return {
      ...base,
      changes: false,
      refused: `${plan.uncheckedBlockers} blocking findings were resolved by someone else and may not have been checked, so a new review should give the verdict`,
    }
  }
  return { ...base, changes: true }
}

const QUESTION_TITLE_CHARS = 60

const clip = (text: string): string =>
  text.length > QUESTION_TITLE_CHARS ? `${text.slice(0, QUESTION_TITLE_CHARS)}...` : text

/** What the new review of the same head says: the replies that moved it. */
export function summaryLine(judgments: readonly Judgment[], plan: ReplyPlan): string {
  const titles = new Map(plan.standing.map((item) => [item.thread, item.title]))
  const asked = new Map(plan.questionThreads.map((item) => [item.thread, item.question.question]))
  const parts = judgments.flatMap((judgment) => {
    const question = asked.get(judgment.thread)
    if (question !== undefined) {
      return judgment.outcome === 'settled' ? [`answered "${clip(question)}"`] : []
    }
    const title = titles.get(judgment.thread) ?? 'a finding'
    if (judgment.outcome === 'settled') return [`settled "${title}"`]
    if (judgment.outcome === 'downgraded') return [`lowered "${title}" to ${judgment.severity}`]
    return []
  })
  const judged = new Set(judgments.map((judgment) => judgment.thread))
  for (const item of plan.questionThreads) {
    if (item.answered && !judged.has(item.thread)) {
      parts.push(`answered "${clip(item.question.question)}"`)
    }
  }
  if (parts.length === 0)
    return 'The open findings allow approval under the current verdict policy.'
  return `Re-assessed after the author's replies: ${parts.join('; ')}.`
}

/**
 * The review input for the same head with the remaining findings. Threaded findings stay in their
 * threads (see `Standing`); body findings and questions are written again so the next
 * review, which reads the newest review of the head, still finds them.
 */
export function replyReviewInput(
  plan: ReplyPlan,
  result: Reassessment,
  judgments: readonly Judgment[],
): ReviewInput {
  const effort = EFFORTS.find((candidate) => candidate === plan.effort) ?? DEFAULT_EFFORT
  return {
    reviewId: reviewIdFor(plan, judgments),
    descriptionHash: plan.descriptionHash,
    effort,
    summary: summaryLine(judgments, plan),
    skipped: [],
    findings: result.remaining.map(asFinding),
    // Already threaded (or asked before threads existed), so none is posted as a thread again.
    questions: result.openQuestions.map((item) => ({ ...item, standing: true as const })),
  }
}
