import { inRun } from '../benchmark/exec.mts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clearLinkedCode } from '../rules/linked-code.mts'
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
import { startLearnings } from './review-learnings.mts'
import { buildReviewContext, reportFields } from './review-context.mts'
import { buildReviewInput } from './review-input.mts'
import { reviewSummary } from './review-summary.mts'
import { webReferences, withReferenceDomains } from './references-prompt.mts'
import { chooseSkills } from './review-select.mts'
import { readRunText, type RunText } from './run-text.mts'
import { runDir } from './run-dir.mts'
import { clearComplete, markComplete } from '../complete-file.mts'
import {
  loadRulePlugins,
  pillarTexts,
  reviewDependencies,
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
  runText: RunText,
): Promise<ReviewResult> {
  const { out, tree } = options
  const initial = await steps.prepare()
  const { headSha, plan: initialPlan, dependencyProblem } = initial
  if (dependencyProblem)
    return { ok: true, summary: await steps.declineDependency(dependencyProblem, headSha) }
  const title = titleOf(out)
  const base = { repo: options.repo, pr: options.pr, title, headSha, effort: initialPlan.effort }
  if (initialPlan.mode === 'skip')
    return skipReview(steps, initialPlan, { ...base, mode: 'skip' }, out, closed, options.focus)
  if (initialPlan.mode === 'approve')
    return approveReview(steps, initialPlan, { ...base, mode: 'approve' }, out, options.focus)
  const { settings, skills, installs } = await loadRulePlugins(steps)
  const web = webReferences(steps.references, steps.webReferences)
  const models = withReferenceDomains(steps.models ?? DEFAULT_STEP_MODELS, web)
  const picked = { out, tree, title, skills, settings, models, installs }
  const { prepared, skillChoice, declared } = await chooseSkills(steps, picked, initial)
  const { plan } = prepared
  const mode = plan.mode === 'full' ? 'full' : initialPlan.mode
  const learningsRead = startLearnings(steps, { ...picked, ...base, baseSha: prepared.baseSha })
  const context = await buildReviewContext({ steps, options, prepared, installs, skillChoice })
  const run = runDir(out, prepared, steps.rulePlugins)
  const analysis = steps.analysis && (await buildAnalysis(await steps.analysis()))
  const harness = { tree, settings, models, exec: steps.exec, headSha }
  const texts = { ...pillarTexts(steps), runText }
  const ranPillars = await runPillarsAndFocus(
    {
      pillars: plan.pillars,
      extra: steps.pillars?.extra ?? [],
      run,
      mode,
      jobs: options.jobs,
      ...texts,
      skills: skillChoice.selected,
      skillFiles: context.skillFiles,
      repositoryRulesIncomplete: prepared.rules?.repositoryRulesIncomplete,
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
  const [{ focus, droppedTargets }, { judged, extraPillars, unreviewed }] = [ranPillars, covered]
  const judgedReview = await judgeReview(steps, {
    repo: options.repo,
    pr: options.pr,
    branch: prepared.headRefName,
    ...harness,
    out,
    title,
    plan,
    mode,
    run,
    judged,
    extraPillars,
    skipped: [...plan.skipped, ...failedSkips(judged), ...covered.skipped],
    focus,
    context,
    analysis,
    web,
    selectedSkills: skillChoice.selected,
    installs,
    learnings: learningsRead,
  })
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
    extras: { focus: reviewFocus, checks: prepared.rules?.checks, unreviewed },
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
    verdict: deriveVerdict(verified, output.questions, unreviewed),
    postWarnings: outcome.warnings,
    skipped,
    skillSelection: skillChoice,
    pillars: judged,
    verifier: { model: output.ran.model, output: { ...output, findings: verified } },
    unreadableInstructions: prepared.rules?.unreadableInstructions,
    linkedWarnings: prepared.rules?.warnings,
    evidence,
    coverage: covered.coverage,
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

/** Runs a whole review headlessly, up to the review, preview and report files; nothing is posted and the labels stay at processing. A failure drops the claim without a requeue unless `skip` closed it. */
export async function runReview(steps: ReviewSteps, options: ReviewOptions): Promise<ReviewResult> {
  // A broken `_run.md` is a configuration problem: it stops the review before the claim.
  const runText = readRunText(join(steps.references, 'pillars'))
  const claim = await steps.claim()
  if (!claim.claimed) return { ok: true, summary: { ...claim } }
  const closed = { value: false }
  try {
    // Inside the guard: a claim must be dropped when the output directory cannot be made.
    mkdirSync(options.out, { recursive: true })
    clearComplete(options.out)
    return await review(
      { ...steps, exec: inRun(steps.exec, options.out) },
      options,
      closed,
      runText,
    ).finally(() => clearLinkedCode(options.out))
  } catch (error) {
    return { ok: false, summary: await failureSummary(error, closed.value ? undefined : steps) }
  }
}
