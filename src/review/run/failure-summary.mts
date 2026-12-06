import { StepFailure } from '../../harness/runner.mts'
import { DiffUnavailableError } from '../diff-unavailable.mts'
import { HeadMovedError } from '../head-moved.mts'
import { CostCeilingReached } from '../step-watch.mts'
import { message, type ReviewSteps } from './review-support.mts'

/**
 * What `review` prints when it stops, after dropping the claim through `steps` (absent when a skip
 * already closed it). A review stopped by the cost ceiling also says so and carries what its steps
 * cost, so `run` can hold it and the tracker row keeps the spend. A failed step that was billed
 * carries its own cost.
 */
export async function failureSummary(
  error: unknown,
  steps: Pick<ReviewSteps, 'abort' | 'keepClaimOnMove'> | undefined,
): Promise<Record<string, unknown>> {
  const summary: Record<string, unknown> = { claimed: true, error: message(error) }
  if (error instanceof HeadMovedError && steps?.keepClaimOnMove === true) {
    // The caller reviews the new head under the same claim, so the claim stays.
    summary.headMoved = true
    return summary
  }
  if (error instanceof CostCeilingReached) {
    summary.costCeilingReached = true
    summary.costUsd = error.spentUsd
  } else if (error instanceof StepFailure && error.usage?.costUsd != null) {
    // A step that was billed and then failed still cost that much.
    summary.costUsd = error.usage.costUsd
  }
  if (error instanceof DiffUnavailableError && error.tooLarge) summary.diffTooLarge = true
  try {
    await steps?.abort(message(error))
  } catch (abortError) {
    summary.abortError = message(abortError)
  }
  return summary
}
