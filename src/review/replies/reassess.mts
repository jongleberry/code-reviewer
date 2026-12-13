import { createHash } from 'node:crypto'

import type { Standing } from '../render.mts'
import { EFFORTS, DEFAULT_EFFORT, type Finding, type ReviewInput } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import { deriveVerdict, type Verdict } from '../render.mts'
import type { Judgment } from './judge.mts'
import { headMoved, type ReplyPlan, type StandingFinding } from './select.mts'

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

/** The same replies judged the same way on the same head give the same id, so a repeated run cannot post twice. */
function reviewIdFor(plan: ReplyPlan, judgments: readonly Judgment[]): string {
  const basis = JSON.stringify([
    plan.headSha,
    judgments.map(({ thread, outcome, severity }) => [thread, outcome, severity]),
  ])
  return `replies-${createHash('sha256').update(basis).digest('hex').slice(0, 32)}`
}

export type Reassessment = {
  before: Verdict
  after: Verdict
  /** The findings still open once the judgments are applied, at their severities then. */
  remaining: StandingFinding[]
  /** Why a changed verdict is not applied; undefined when it may be, or when it did not change. */
  refused?: string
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
  if (headMoved(plan)) {
    // The commits since the review were not reviewed as a whole, so no verdict, approval or label
    // may follow from replies about them; the threads alone are answered.
    return {
      before: plan.posted,
      after: plan.posted,
      remaining,
      changes: false,
      refused: `the head moved since the review (${plan.reviewedSha.slice(0, 12)}), so only a follow-up review gives a verdict on the new head`,
    }
  }
  if (plan.unreadThreads > 0) {
    // An unread thread may hold an open finding of this reviewer that `standing` lacks, so the
    // verdict derived from `standing` could be too lenient; the threads alone are answered.
    return {
      before: plan.posted,
      after: plan.posted,
      remaining,
      changes: false,
      refused: `${plan.unreadThreads} older review threads were not read, so the verdict is kept; a follow-up review reads them`,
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
  const after = deriveVerdict(remaining.map(asFinding), plan.questions)
  const lower = (verdict: Verdict) => STRICTNESS.indexOf(verdict) < STRICTNESS.indexOf(plan.posted)
  const base = { before, after, remaining }
  if (!lower(after)) return { ...base, changes: false }
  if (before !== plan.posted) {
    return {
      ...base,
      changes: false,
      refused: `the findings still open give ${before}, not the posted ${plan.posted}, so something outside them shaped that verdict; a full review should re-assess it`,
    }
  }
  return { ...base, changes: true }
}

/** What the new review of the same head says: the replies that moved it. */
export function summaryLine(judgments: readonly Judgment[], plan: ReplyPlan): string {
  const titles = new Map(plan.standing.map((item) => [item.thread, item.title]))
  const parts = judgments.flatMap((judgment) => {
    const title = titles.get(judgment.thread) ?? 'a finding'
    if (judgment.outcome === 'settled') return [`settled "${title}"`]
    if (judgment.outcome === 'downgraded') return [`lowered "${title}" to ${judgment.severity}`]
    return []
  })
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
    questions: plan.questions,
  }
}
