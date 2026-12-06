import { join } from 'node:path'

import type { Exec } from '../benchmark/exec.mts'
import type { SkippedPillar } from '../finding.mts'
import type { StepModels } from '../models.mts'
import type { ReviewPlan } from '../plan.mts'
import type { PluginInstall } from '../plugins.mts'
import { throwIfStopped } from '../step-watch.mts'
import { answerOptions } from './answers-rules.mts'
import type { buildAnalysis } from './analysis-prompt.mts'
import { applyApprovalCheck } from './approval-check.mts'
import { approvalCheckInput } from './approval-check-prompt.mts'
import { withEarlier } from './earlier-run.mts'
import { applyEvidence } from './evidence-step.mts'
import type { FocusRun } from './focus-run.mts'
import type { WebReferences } from './references-prompt.mts'
import { withCarriedCoverage } from './review-coverage.mts'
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
  context: Built
  analysis: Analysis | undefined
  web: WebReferences | undefined
  selectedSkills: readonly string[]
  installs: PluginInstall[]
  settings: object
  models: StepModels
  exec: Exec
}

/** The verifier, the approval check and the evidence step, in that order. */
export async function judgeReview(steps: ReviewSteps, input: JudgeInput) {
  const { out, tree, headSha, mode, run, judged, models } = input
  const harness = { tree, settings: input.settings, models, exec: input.exec, headSha }
  const { findings, blocks } = await withEarlier({
    out,
    tree,
    headSha,
    exec: input.exec,
    findings: flattenFindings(judged),
  })
  const extraPillars = withCarriedCoverage(input.extraPillars, findings)
  const {
    output,
    report: followUps,
    skipped: followUpSkips,
  } = await verifyWithFollowUps(
    {
      verifierPrompt: read(join(steps.references, 'verifier.md')),
      references: steps.references,
      run,
      findings,
      skipped: input.skipped,
      ...verifierContext(out, steps.answers === true),
      ...verifierContextFields(input.context),
      ...blocks,
      ...(input.focus === undefined
        ? {}
        : { focus: input.focus.answers, focusCalls: input.focus.calls }),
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
  writeJson(join(out, 'verifier.json'), { ...output, dropped: [...output.dropped] })
  const second = await applyApprovalCheck({
    enabled: steps.approvalCheck,
    mode,
    model: 'opus', // the check stays on the large tier, whatever tier the verifier ran on
    extraPillars,
    ...harness,
    input: approvalCheckInput(steps.references, run, output, judged, findings, skipped),
  })
  throwIfStopped(models.watch)
  const { evidence, findings: verified } = await applyEvidence({
    setup: () => steps.evidence(),
    readPrompt: () => read(join(steps.references, 'evidence.md')),
    out,
    title: input.title,
    pullRequestSummary: output.pullRequestSummary,
    findings: second.findings,
    mode,
    ...harness,
  })
  throwIfStopped(models.watch)
  return { findings, output, second, evidence, verified, followUps }
}
