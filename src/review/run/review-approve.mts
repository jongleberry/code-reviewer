import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { readDependencies } from '../dependency.mts'
import type { ReviewInput } from '../finding.mts'
import type { Mode } from '../mode.mts'
import type { ReviewPlan } from '../plan.mts'
import { buildReport } from './report.mts'
import { writeReportFiles } from './report-file.mts'
import { renderPreview } from './preview.mts'
import { reviewSummary } from './review-summary.mts'
import { writeJson, type ReviewResult, type ReviewSteps } from './review-support.mts'

/** The one line an approval without a model review says; `summary` of its `review.json`. */
export const LOCKFILE_APPROVAL =
  '**Approved without a model review:** a Dependabot pull request that changes only lockfiles.'

/**
 * Writes the approval a lockfile-only Dependabot pull request gets: a `review.json` with no
 * findings that the normal `post` step sends, so its labels, check run, marker and tracker row are
 * those of any approval. No pillar, verifier or evidence step runs.
 */
export async function approveReview(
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
  focus?: readonly string[],
): Promise<ReviewResult> {
  // Points the requester gave are never dropped without saying so.
  const note = focus === undefined ? '' : ' The requested checks were not run.'
  // What `prepare` found the pull request depends on keeps its notice on an approval too.
  const dependencies = readDependencies(out) ?? []
  const input: ReviewInput = {
    reviewId: randomUUID(),
    effort: plan.effort,
    summary: `${LOCKFILE_APPROVAL}${note}`,
    skipped: [],
    findings: [],
    questions: [],
    ...(dependencies.length === 0 ? {} : { dependencies }),
  }
  writeJson(join(out, 'review.json'), input)
  const outcome = await steps.preview(input, base.headSha)
  writeFileSync(join(out, 'preview.md'), renderPreview(outcome))
  const data = buildReport({
    ...base,
    reasons: plan.reasons,
    verdict: 'Approve',
    postWarnings: outcome.warnings,
    skipped: plan.skipped,
    skillSelection: { selected: [], available: 0, usage: null },
    pillars: [],
    dependencies,
  })
  return {
    ok: true,
    summary: reviewSummary({
      data,
      verified: [],
      questions: [],
      check: undefined,
      report: writeReportFiles(out, data),
      out,
      headSha: base.headSha,
    }),
  }
}
