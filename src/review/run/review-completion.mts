import { throwIfStopped } from '../step-watch.mts'
import type { CoverageReport } from './coverage-step.mts'
import { runCompletion, type CompletionReport } from './completion-step.mts'
import type { PillarsInput } from './pillars.mts'
import type { ReviewSteps } from './review-support.mts'
import type { PillarResult } from './types.mts'

/**
 * Runs the completion pass after the pillars and the coverage pass. A cut-off pillar's findings
 * from it join that pillar's own result, in the one list the verifier's sources and the report
 * both index, so the verifier judges them as it does the pillar's others.
 */
export async function addCompletion(
  steps: Pick<ReviewSteps, 'completion'>,
  input: {
    pillars: PillarsInput
    results: readonly PillarResult[]
    judged: readonly PillarResult[]
    coverage: CoverageReport
  },
): Promise<{ judged: PillarResult[]; completion: CompletionReport }> {
  const { judged, report } = await runCompletion({ settings: steps.completion, ...input })
  // A ceiling stop during the pass would otherwise read as failed subagents.
  throwIfStopped(input.pillars.models?.watch)
  return { judged, completion: report }
}
