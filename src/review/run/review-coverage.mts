import type { Unreviewed } from '../unreviewed.mts'
import type { Finding, SkippedPillar } from '../finding.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import type { StepModels } from '../models.mts'
import type { Pillar } from '../pillar-name.mts'
import { throwIfStopped } from '../step-watch.mts'
import type { Exec } from '../benchmark/exec.mts'
import { runCoverage, type CoverageReport } from './coverage-step.mts'
import type { RunDir } from './pillar-prompt.mts'
import type { RunText } from './run-text.mts'
import type { ReviewSteps } from './review-support.mts'
import type { PillarResult } from './types.mts'

/**
 * Runs the coverage pass after the pillars. Its result joins the pillars the verifier judges, in
 * the one list the verifier's sources and the report both index, and its name joins the names a
 * finding's `pillar` may take.
 */
export async function addCoverage(
  steps: Pick<ReviewSteps, 'coverage'>,
  input: {
    mode: 'light' | 'full'
    run: RunDir
    tree: string
    /** What the planned pillars returned, and everything judged so far. */
    results: readonly PillarResult[]
    judged: readonly PillarResult[]
    extraPillars: readonly string[]
    contract: string
    runText: RunText
    readPillar(pillar: Pillar): string
    contextFile: string | undefined
    settings: object
    models: StepModels
    exec: Exec
  },
): Promise<{
  judged: PillarResult[]
  extraPillars: string[]
  skipped: SkippedPillar[]
  coverage: CoverageReport
  unreviewed: Unreviewed | undefined
}> {
  const { report, result, skipped, unreviewed, changed } = await runCoverage({
    settings: steps.coverage,
    mode: input.mode,
    run: input.run,
    tree: input.tree,
    results: input.results,
    contract: input.contract,
    runText: input.runText,
    readPrompt: () => input.readPillar(COVERAGE_PILLAR),
    contextFile: input.contextFile,
    settingsObject: input.settings,
    models: input.models,
    exec: input.exec,
  })
  // A ceiling stop during the pass would otherwise read as failed subagents.
  throwIfStopped(input.models.watch)
  return {
    judged: result === undefined ? [...input.judged] : [...input.judged, result],
    extraPillars:
      result === undefined ? [...input.extraPillars] : [...input.extraPillars, COVERAGE_PILLAR],
    skipped,
    coverage: report,
    unreviewed: unreviewed.length === 0 ? undefined : { count: unreviewed.length, total: changed },
  }
}

/**
 * The pillar names the verifier's output may carry: `names`, plus `coverage` when an input finding
 * has it. A follow-up that did not run the pass can still carry a finding of an earlier review's
 * pass, and the verifier must be able to keep it under its own pillar.
 */
export function withCarriedCoverage(
  names: readonly string[],
  findings: readonly Finding[],
): string[] {
  const carried =
    !names.includes(COVERAGE_PILLAR) &&
    findings.some((finding) => finding.pillar === COVERAGE_PILLAR)
  return carried ? [...names, COVERAGE_PILLAR] : [...names]
}
