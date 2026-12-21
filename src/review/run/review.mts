import { inRun } from '../benchmark/exec.mts'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { clearLinkedCode } from '../rules/linked-code.mts'
import { DEFAULT_STEP_MODELS } from '../models.mts'
import { throwIfStopped } from '../step-watch.mts'
import { failedSkips } from './failed-skips.mts'
import { failureSummary } from './failure-summary.mts'
import { approveReview } from './review-approve.mts'
import { skipReview } from './review-skip.mts'
import { buildAnalysis } from './analysis-prompt.mts'
import { requireAnswer } from './require-answer.mts'
import { addCompletion } from './review-completion.mts'
import { addCoverage } from './review-coverage.mts'
import type { PillarsInput } from './pillars.mts'
import { runPillarsAndFocus, selectedReviewTargets } from './review-focus.mts'
import { finishReview } from './review-finish.mts'
import { judgeReview } from './review-judge.mts'
import { startLearnings } from './review-learnings.mts'
import { buildReviewContext } from './review-context.mts'
import { webReferences, withReferenceDomains } from './references-prompt.mts'
import { chooseSkills } from './review-select.mts'
import { readRunText, type RunText } from './run-text.mts'
import { runDir } from './run-dir.mts'
import { clearComplete } from '../complete-file.mts'
import {
  loadRulePlugins,
  pillarTexts,
  titleOf,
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
  const pillarsInput: PillarsInput = {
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
  }
  const ranPillars = await runPillarsAndFocus(
    pillarsInput,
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
  const completed = await addCompletion(steps, {
    pillars: pillarsInput,
    results: ranPillars.results,
    judged: covered.judged,
    coverage: covered.coverage,
  })
  const [{ focus, droppedTargets }, { extraPillars }, { judged, completion }] = [
    ranPillars,
    covered,
    completed,
  ]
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
  return finishReview(steps, {
    out,
    headSha,
    base,
    plan,
    mode,
    run,
    prepared,
    judgedReview,
    judged,
    skillChoice,
    covered,
    completion,
    context,
    focus,
    droppedTargets,
  })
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
