import type { ReviewDeps } from '../cli/deps.mts'
import { checkRunFor, labelsFor } from '../cli/review-settings.mts'
import { abortedStep, type PullTarget } from '../review/index.mts'
import { claimHeld } from '../review/label-claim-steps.mts'
import { preflight, type Preflight } from './preflight.mts'

/** How many times one run reviews a head that moved under it before it hands the request back. */
export const MAX_FOLLOW_UPS = 2

/**
 * The head a follow-up review covers, or undefined when this run no longer holds the claim (its
 * in-progress label is gone, or a hold or completion appeared). A request label does not count:
 * it is the author's request for the new head, which the follow-up answers. The read skips the
 * checks that would stop at this run's own in-progress label.
 */
export async function movedHead(
  deps: ReviewDeps,
  pull: PullTarget,
): Promise<Extract<Preflight, { names: unknown }> | undefined> {
  const names = await labelsFor(deps, pull.repo)
  if (!(await claimHeld(deps.createLabelIo(pull), names))) return undefined
  // A forced preflight never answers with a noop.
  return (await preflight(deps, pull, true)) as Extract<Preflight, { names: unknown }>
}

/** Completes the check run of the head this run moves on from, so it is not left in progress. */
export async function cancelOldHead(deps: ReviewDeps, pull: PullTarget, headSha: string) {
  await checkRunFor(
    deps,
    pull,
    abortedStep('The head moved; the new head is reviewed on its own check run.'),
    headSha,
  )
}
