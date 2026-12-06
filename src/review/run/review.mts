import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { DEFAULT_STEP_MODELS } from '../models.mts'
import { throwIfStopped } from '../step-watch.mts'
import { deriveVerdict } from '../render.mts'
import { buildReport, type ReportData } from './report.mts'
import { writeReportFiles } from './report-file.mts'
import { failedSkips } from './failed-skips.mts'
import { failureSummary } from './failure-summary.mts'
import { approveReview } from './review-approve.mts'
import { skipReview } from './review-skip.mts'
import { buildAnalysis } from './analysis-prompt.mts'
import { renderPreview } from './preview.mts'
import { requireAnswer } from './require-answer.mts'
import { keptFocus } from './focus-kept.mts'
import { addCoverage } from './review-coverage.mts'
import { runPillarsAndFocus, selectedReviewTargets } from './review-focus.mts'
import { judgeReview } from './review-judge.mts'
import { buildReviewContext, reportFields } from './review-context.mts'
import { buildReviewInput } from './review-input.mts'
import { reviewSummary } from './review-summary.mts'
import { webReferences, withReferenceDomains } from './references-prompt.mts'
import { loadPluginTargets } from './plugin-targets.mts'
import { chooseSkills } from './review-select.mts'
import { clearComplete, markComplete } from '../complete-file.mts'
import {
  loadRulePlugins,
  pillarTexts,
  reviewDependencies,
  runDir,
  titleOf,
  writeJson,
  type ReviewOptions,
  type ReviewResult,
  type ReviewSteps,
} from './review-support.mts'
export type { ReviewOptions, ReviewResult, ReviewSteps }
async function review(
  steps: ReviewSteps,
  options: ReviewOptions,
  closed: { value: boolean },
): Promise<ReviewResult> {
  const { out, tree } = options
  const prepared = await steps.prepare()
  const { plan, headSha } = prepared
  const title = titleOf(out)
  const base = { repo: options.repo, pr: options.pr, title, headSha, effort: plan.effort }
  const { mode } = plan
  if (mode === 'skip') return skipReview(steps, plan, { ...base, mode }, out, closed, options.focus)
  if (mode === 'approve') return approveReview(steps, plan, { ...base, mode }, out, options.focus)
  const { settings, skills, installs } = await loadRulePlugins(steps)
  const web = webReferences(steps.references, steps.webReferences)
  const models = withReferenceDomains(steps.models ?? DEFAULT_STEP_MODELS, web)
  // With every check switched off there is nothing to offer, so the declarations are not read.
  const declared =
    mode === 'full' && steps.targets?.disabled !== 'all'
      ? loadPluginTargets(installs, steps.rulePlugins)
      : undefined
  const picked = {
    out,
    tree,
    title,
    plan,
    skills,
    settings,
    models,
    ...(declared === undefined
      ? {}
      : { pluginTargets: declared.targets, ignoredTargets: declared.ignored }),
  }
  const skillChoice = await chooseSkills(steps, picked)
  const context = await buildReviewContext({ steps, options, prepared, installs, skillChoice })
  const run = runDir(out, plan.sinceSha, steps.rulePlugins, plan.sinceRewritten === true)
  const analysis = steps.analysis && (await buildAnalysis(await steps.analysis()))
  const harness = { tree, settings, models, exec: steps.exec, headSha }
  const texts = pillarTexts(steps)
  const ranPillars = await runPillarsAndFocus(
    {
      pillars: plan.pillars,
      extra: steps.pillars?.extra ?? [],
      run,
      mode,
      jobs: options.jobs,
      ...texts,
      skills: skillChoice.selected,
      analysis,
      contextFile: context.file,
      ...(web === undefined ? {} : { web }),
      ...harness,
    },
    options.focus,
    { ...prepared, pr: options.pr },
    selectedReviewTargets(steps, mode, skillChoice.targets, declared?.targets),
  )
  // A pillar the ceiling kept from starting looks like a failed one, so stop before judging them.
  throwIfStopped(models.watch)
  requireAnswer(ranPillars.results, out)
  const covered = await addCoverage(steps, {
    ...ranPillars,
    ...texts,
    ...harness,
    mode,
    run,
    contextFile: context.file,
  })
  const { focus, droppedTargets } = ranPillars
  const { judged, extraPillars } = covered
  const pillarSkips = [...plan.skipped, ...failedSkips(judged), ...covered.skipped]
  const { findings, output, second, evidence, verified, followUps } = await judgeReview(steps, {
    ...harness,
    out,
    title,
    plan,
    mode,
    run,
    judged,
    extraPillars,
    skipped: pillarSkips,
    focus,
    context,
    analysis,
    web,
    selectedSkills: skillChoice.selected,
    installs,
  })
  const posted = second.summary === undefined ? output : { ...output, summary: second.summary }
  const dependencies = reviewDependencies(run, output.dependencies)
  const reviewFocus = keptFocus(focus?.answers, verified, findings, output.dropped, focus?.calls)
  const input = buildReviewInput({
    effort: plan.effort,
    output: posted,
    skipped: second.skipped,
    findings: verified,
    questions: second.questions,
    run,
    dependencies,
    descriptionHash: prepared.descriptionHash,
    extras: { focus: reviewFocus, checks: prepared.rules?.checks },
  })
  writeJson(join(out, 'review.json'), input)
  markComplete(out, headSha)
  const outcome = await steps.preview(input, headSha)
  writeFileSync(join(out, 'preview.md'), renderPreview(outcome))
  const data: ReportData = buildReport({
    ...base,
    mode,
    reasons: plan.reasons,
    verdict: deriveVerdict(verified, second.questions, second.skipped),
    postWarnings: outcome.warnings,
    skipped: second.skipped,
    skillSelection: skillChoice,
    pillars: judged,
    verifier: {
      model: output.ran.model,
      output: { ...posted, findings: verified, questions: second.questions },
    },
    evidence,
    approvalCheck: second.check,
    coverage: covered.coverage,
    followUps,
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
      questions: second.questions,
      check: second.check,
      report: writeReportFiles(out, data),
      out,
      headSha,
    }),
  }
}

/** Runs a whole review headlessly, up to the review, preview and report files; nothing is posted and the labels stay at processing. A failure drops the claim without a requeue unless `skip` closed it. */
export async function runReview(steps: ReviewSteps, options: ReviewOptions): Promise<ReviewResult> {
  const claim = await steps.claim()
  if (!claim.claimed) return { ok: true, summary: { ...claim } }
  const closed = { value: false }
  try {
    // Inside the guard: a claim must be dropped when the output directory cannot be made.
    mkdirSync(options.out, { recursive: true })
    clearComplete(options.out)
    return await review(steps, options, closed)
  } catch (error) {
    return { ok: false, summary: await failureSummary(error, closed.value ? undefined : steps) }
  }
}
