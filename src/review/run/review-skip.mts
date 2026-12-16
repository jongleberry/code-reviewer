import type { Mode } from '../mode.mts'
import type { ReviewPlan } from '../plan.mts'
import { buildReport } from './report.mts'
import { writeReportFiles } from './report-file.mts'
import { skipResult, type ReviewResult, type ReviewSteps } from './review-support.mts'

/** Automatic skips close the claim. Held skips leave it open until run applies the hold. */
export async function skipReview(
  steps: ReviewSteps,
  plan: ReviewPlan,
  base: {
    repo: string
    pr: number
    title: string
    headSha: string
    effort: ReviewPlan['effort']
    mode: Mode
  },
  out: string,
  closed: { value: boolean },
  focus?: readonly string[],
): Promise<ReviewResult> {
  // Points the requester gave are never dropped without saying so.
  const skipReason = `${plan.skipReason as string}${focus === undefined ? '' : ' The requested checks were not run.'}`
  if (!steps.checkHeldSkip) {
    await steps.skip(skipReason, base.headSha)
    closed.value = true
  }
  const data = buildReport({
    ...base,
    reasons: plan.reasons,
    skipReason,
    verdict: null,
    skipped: plan.skipped,
    skillSelection: { selected: [], available: 0, usage: null },
    pillars: [],
  })
  const result = skipResult(base.mode, base.headSha, writeReportFiles(out, data))
  if (steps.checkHeldSkip) {
    await steps.checkHeldSkip(base.headSha)
    result.summary.heldSkipReason = skipReason
  }
  return result
}
