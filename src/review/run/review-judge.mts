import { join } from 'node:path'

import type { Exec } from '../benchmark/exec.mts'
import type { SkippedPillar } from '../finding.mts'
import type { StepModels } from '../models.mts'
import type { ReviewPlan } from '../plan.mts'
import type { PluginInstall } from '../plugins.mts'
import { throwIfStopped } from '../step-watch.mts'
import { answerOptions } from './answers-rules.mts'
import type { buildAnalysis } from './analysis-prompt.mts'
import { withEarlier } from './earlier-run.mts'
import { applyEvidence } from './evidence-step.mts'
import type { FocusRun } from './focus-run.mts'
import { writeLearnings } from './learnings-write.mts'
import { learningsReport, type LearningsRead } from './learnings-read.mts'
import type { WebReferences } from './references-prompt.mts'
import { withCarriedCoverage } from './review-coverage.mts'
import { findingChecks } from './focus-checks.mts'
import { flattenFindings } from './report.mts'
import { verifierContextFields, type buildReviewContext } from './review-context.mts'
import { read, writeJson, type ReviewSteps } from './review-support.mts'
import type { PillarResult } from './types.mts'
import { verifyWithFollowUps } from './follow-up-step.mts'
import { verifierContext } from './verifier-context.mts'
import type { RunDir } from './pillar-prompt.mts'

type Built = Awaited<ReturnType<typeof buildReviewContext>>
type Analysis = Awaited<ReturnType<typeof buildAnalysis>>

export type JudgeInput = {
  repo: string
  pr: number
  branch: string | undefined
  out: string
  tree: string
  title: string
  headSha: string
  plan: ReviewPlan
  mode: 'light' | 'full'
  run: RunDir
  /** What every pillar-shaped step returned, the coverage pass included, and the names a finding's pillar may take. */
  judged: readonly PillarResult[]
  extraPillars: readonly string[]
  skipped: SkippedPillar[]
  focus: FocusRun | undefined
  /** The learnings read, started beside the pillars; it resolves to none when no service is configured. */
  learnings: Promise<LearningsRead | undefined>
  context: Built
  analysis: Analysis | undefined
  web: WebReferences | undefined
  selectedSkills: readonly string[]
  installs: PluginInstall[]
  settings: object
  models: StepModels
  exec: Exec
}

/** The verifier and the evidence step, in that order. */
export async function judgeReview(steps: ReviewSteps, input: JudgeInput) {
  const { out, tree, headSha, mode, run, judged, models } = input
  const harness = { tree, settings: input.settings, models, exec: input.exec, headSha }
  const pillars = flattenFindings(judged)
  const { findings, blocks } = await withEarlier({
    out,
    tree,
    headSha,
    exec: input.exec,
    findings: pillars,
  })
  const extraPillars = withCarriedCoverage(input.extraPillars, findings)
  const learned = await input.learnings
  const {
    output,
    report: followUps,
    skipped: followUpSkips,
  } = await verifyWithFollowUps(
    {
      ...(steps.learnings ? { learningEvidence: { pr: input.pr, head: headSha } } : {}),
      verifierPrompt: read(join(steps.references, 'verifier.md')),
      references: steps.references,
      run,
      findings,
      skipped: input.skipped,
      ...verifierContext(out, steps.answers === true),
      ...verifierContextFields(input.context),
      ...blocks,
      ...(input.focus === undefined ? {} : { focus: input.focus }),
      ...(learned === undefined ? {} : { learnings: learned.kept }),
      analysis: input.analysis,
      ...(input.web === undefined ? {} : { web: input.web }),
    },
    {
      model: input.plan.verifierModel,
      extraPillars,
      mode,
      ...harness,
      ...answerOptions(steps, input.installs, input.selectedSkills),
    },
    {
      rounds: steps.followUps?.rounds ?? 0,
      readPrompt: () => read(join(steps.references, 'follow-up.md')),
    },
  )
  const skipped = [...input.skipped, ...followUpSkips]
  const checks = findingChecks(output.sources, findings, input.focus)
  writeJson(join(out, 'verifier.json'), {
    ...output,
    dropped: [...output.dropped],
    ...(checks.some((check) => check !== null) ? { checks } : {}),
  })
  throwIfStopped(models.watch)
  const { evidence, findings: verified } = await applyEvidence({
    setup: () => steps.evidence(),
    readPrompt: () => read(join(steps.references, 'evidence.md')),
    out,
    title: input.title,
    pullRequestSummary: output.pullRequestSummary,
    findings: output.findings,
    mode,
    ...harness,
  })
  throwIfStopped(models.watch)
  if (steps.learnings && learned)
    await writeLearnings(steps.learnings.write, { ...input, pillars, learned, output })
  const learnings = learned === undefined ? undefined : learningsReport(learned)
  return { findings, output, skipped, evidence, verified, followUps, learnings }
}
