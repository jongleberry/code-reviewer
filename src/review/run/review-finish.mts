import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { markComplete } from '../complete-file.mts'
import type { Effort } from '../finding.mts'
import { deriveVerdict } from '../render.mts'
import { keptFocus } from './focus-kept.mts'
import type { PillarsAndFocus } from './review-focus.mts'
import type { CompletionReport } from './completion-step.mts'
import { cutOffSteps } from './incomplete.mts'
import { renderPreview } from './preview.mts'
import { buildReport, type ReportData } from './report.mts'
import { writeReportFiles } from './report-file.mts'
import type { ReviewContext } from './review-context.mts'
import { reportFields } from './review-context.mts'
import { buildReviewInput } from './review-input.mts'
import type { judgeReview } from './review-judge.mts'
import type { addCoverage } from './review-coverage.mts'
import { reviewSummary } from './review-summary.mts'
import type { RunDir } from './pillar-prompt.mts'
import {
  reviewDependencies,
  writeJson,
  type ReviewResult,
  type ReviewSteps,
} from './review-support.mts'
import type { SkillChoice, PillarResult } from './types.mts'
import type { PrepareSummary } from '../prepare-summary.mts'
import type { Mode } from '../mode.mts'

/** What a finished judging leaves for the files: the review, its preview and the report. */
export async function finishReview(
  steps: Pick<ReviewSteps, 'preview'>,
  parts: {
    out: string
    headSha: string
    base: { repo: string; pr: number; title: string; headSha: string; effort: Effort }
    plan: PrepareSummary['plan']
    mode: Mode
    run: RunDir
    prepared: Pick<PrepareSummary, 'descriptionHash' | 'rules'>
    judgedReview: Awaited<ReturnType<typeof judgeReview>>
    judged: PillarResult[]
    skillChoice: SkillChoice
    covered: Awaited<ReturnType<typeof addCoverage>>
    completion: CompletionReport
    context: ReviewContext
    focus: PillarsAndFocus['focus']
    droppedTargets: string[]
  },
): Promise<ReviewResult> {
  const { out, headSha, base, plan, mode, run, prepared, judgedReview, judged } = parts
  const { skillChoice, covered, completion, context, focus, droppedTargets } = parts
  const { findings, output, skipped, evidence, verified, followUps, learnings } = judgedReview
  const dependencies = reviewDependencies(run, output.dependencies)
  const reviewFocus = keptFocus(focus?.answers, verified, findings, output.dropped, focus?.calls)
  const input = buildReviewInput({
    effort: plan.effort,
    output,
    skipped,
    findings: verified,
    questions: output.questions,
    run,
    dependencies,
    descriptionHash: prepared.descriptionHash,
    extras: {
      focus: reviewFocus,
      checks: prepared.rules?.checks,
      unread: completion.unread,
      cutOff: cutOffSteps(judged, completion),
    },
  })
  writeJson(join(out, 'review.json'), input)
  markComplete(out, headSha)
  const outcome = await steps.preview(input, headSha)
  writeFileSync(join(out, 'preview.md'), renderPreview(outcome))
  const data: ReportData = buildReport({
    ...base,
    effort: plan.effort,
    mode,
    reasons: plan.reasons,
    verdict: deriveVerdict(verified, output.questions),
    postWarnings: outcome.warnings,
    skipped,
    skillSelection: skillChoice,
    pillars: judged,
    verifier: { model: output.ran.model, output: { ...output, findings: verified } },
    unreadableInstructions: prepared.rules?.unreadableInstructions,
    linkedWarnings: prepared.rules?.warnings,
    evidence,
    coverage: covered.coverage,
    completion,
    followUps,
    learnings,
    stack: run.stack,
    push: run.push,
    carried: run.carried,
    dependencies,
    focus: reviewFocus,
    droppedTargets,
    ...reportFields(context),
  })
  return {
    ok: true,
    summary: reviewSummary({
      data,
      verified,
      questions: output.questions,
      report: writeReportFiles(out, data),
      out,
      headSha,
    }),
  }
}
