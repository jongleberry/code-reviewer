import type { ReviewDeps } from '../cli/deps.mts'
import { checkRunFor, labelsFor } from '../cli/review-settings.mts'
import { abortedStep, type PullTarget } from '../review/index.mts'
import { claimHeld, releaseLostClaim } from '../review/label-claim-steps.mts'
import { release } from './finish.mts'
import { RUN_EXIT, runLine, type RunLine } from './output.mts'
import { preflight, type Preflight } from './preflight.mts'

/** How many times one run reviews a head that moved under it before it hands the request back. */
export const MAX_FOLLOW_UPS = 2

type Ready = Extract<Preflight, { names: unknown }>

/** What a run does next after a head moved: end with this line, or review `pre`. */
export type NextPass = { line: RunLine } | { pre: Ready }

/** Completes the check run of the head this run moves on from, so it is not left in progress. */
export async function cancelOldHead(deps: ReviewDeps, pull: PullTarget, headSha: string) {
  await checkRunFor(
    deps,
    pull,
    abortedStep('The head moved; the new head is reviewed on its own check run.'),
    headSha,
  )
}

/**
 * The pass after a head moved. The new head goes through the gates an ordinary run honours.
 * Without a claim (`held` false: the move was found before the claim) that is the whole check.
 * With the claim, only this run's own in-progress label is ignored, and only while it is still on
 * and no hold or completion has appeared; a request label is not a sign of loss, as it may be the
 * author's request for the new head, which this pass answers. A head that needs no review ends the
 * run and gives the claim back.
 */
export async function nextPass(
  deps: ReviewDeps,
  pull: PullTarget,
  state: { held: boolean; force: boolean; pre: Ready; base: Partial<RunLine> },
): Promise<NextPass> {
  const { held, base } = state
  const noop = (reason: string, headSha: string | undefined, problem?: string): NextPass => ({
    line: runLine('noop', RUN_EXIT.noop, {
      ...base,
      ...(headSha === undefined ? {} : { headSha }),
      reason,
      ...(problem === undefined ? {} : { problems: [problem], attention: [problem] }),
    }),
  })
  if (!held) {
    const next = await preflight(deps, pull, state.force)
    return next.noop === undefined ? { pre: next } : noop(next.noop, next.headSha, next.problem)
  }
  const names = await labelsFor(deps, pull.repo)
  const io = deps.createLabelIo(pull)
  if (!(await claimHeld(io, names))) {
    // A hold or completion that appeared stays; only this run's own in-progress label goes.
    if ((await io.labels()).includes(names.processing)) await releaseLostClaim(io, names)
    await cancelOldHead(deps, pull, state.pre.headSha)
    return noop('the claim is gone; the new head is not reviewed here', undefined)
  }
  const next = await preflight(deps, pull, false, true)
  if (next.noop === undefined) return { pre: next }
  await cancelOldHead(deps, pull, state.pre.headSha)
  // The already-reviewed answer restored the labels itself, inside the preflight.
  if (!(await io.labels()).includes(names.processing)) return noop(next.noop, next.headSha)
  const problem = await release(pull, deps, 'drop', { reason: next.noop, headSha: next.headSha })
  return noop(next.noop, next.headSha, problem)
}
