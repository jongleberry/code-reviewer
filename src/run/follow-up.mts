import type { ReviewDeps } from '../cli/deps.mts'
import { checkRunFor, labelsFor } from '../cli/review-settings.mts'
import { abortedStep, type PullTarget } from '../review/index.mts'
import { claimHeld } from '../review/label-claim-steps.mts'
import { release } from './finish.mts'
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
): Promise<(Preflight & { problem?: string }) | undefined> {
  const names = await labelsFor(deps, pull.repo)
  const io = deps.createLabelIo(pull)
  if (!(await claimHeld(io, names))) {
    // A hold or completion that appeared stays; only this run's own in-progress label goes.
    if ((await io.labels()).includes(names.processing)) await io.remove(names.processing)
    return undefined
  }
  // Not forced: a review of the new head, a waiting unposted review, an earlier cost stop and a
  // hold answer as they would for an ordinary run. Only this run's own in-progress label is ignored.
  const next = await preflight(deps, pull, false, true)
  if (next.noop === undefined) return next
  // Another gate answered without a review: the claim goes back (the already-reviewed answer
  // restored the labels itself, inside the preflight, as an ordinary run does).
  if (!(await io.labels()).includes(names.processing)) return next
  const problem = await release(pull, deps, 'drop', { reason: next.noop, headSha: next.headSha })
  return problem === undefined ? next : { ...next, problem }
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
