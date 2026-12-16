import {
  STARTED,
  abortReview,
  abortedStep,
  claimReview,
  heldStep,
  postingFinished,
  reviewStatus,
  prepareReview,
  resolveThreads,
  skipPullRequest,
  skippedStep,
  undoClaim,
  type PullTarget,
} from '../review/index.mts'
import { declineIfRebaseNeeded } from './rebase-decline.mts'
import { claimRetryWriter, writeAbortRequeue } from '../review/requeue-record.mts'
import { splitRepo } from '../gh-cli/index.mts'
import { earlierFor, reviewedBaseFor } from './prepare-earlier.mts'
import { requireValidConfig } from './config-check.mts'
import { authCommand } from './command-auth.mts'
import type { ReviewDeps } from './deps.mts'
import type { LoopValues } from './loop-values.mts'
import { parseOwners } from './owners.mts'
import { listQueueFor } from './queue.mts'
import { settings } from './command-settings.mts'
import {
  checkRunFor,
  checkStateFor,
  effort,
  labelsFor,
  prepareSettingsFor,
} from './review-settings.mts'
const pullUrl = (target: PullTarget) => `https://github.com/${target.repo}/pull/${target.pr}`

/** Takes a requested review; the outcome says whether it was claimed. */
export async function claimCommand(values: LoopValues, target: () => PullTarget, deps: ReviewDeps) {
  await requireValidConfig(deps, target().repo)
  const force = values.force === true
  const ownClaim = values.ownClaim === true
  const status = force || ownClaim ? undefined : await reviewStatus(deps.createIo(target()))
  // A head reviewed under an older description is claimed again, as the request says. A review
  // covers its head only once posting finished, which the completed check at the head shows; a
  // check that cannot be read is an error, never a reason to answer or to claim.
  let headReviewed = false
  if (status?.current === true && !status.descriptionChanged) {
    const check = await checkStateFor(deps, target(), status.headSha)
    if (check.kind === 'unreadable') {
      throw new Error(
        `could not read the check run at ${status.headSha}, so whether it is reviewed is unknown: ${check.reason}`,
      )
    }
    headReviewed = postingFinished(check)
  }
  const labelIo = deps.createLabelIo(target())
  const outcome = await claimReview(labelIo, await labelsFor(deps, target().repo), {
    force,
    ...(ownClaim ? { ownClaim } : {}),
    headReviewed,
    liveClaim: async () => {
      if (!status) return false
      const check = await checkStateFor(deps, target(), status.headSha)
      return check.kind === 'in_progress' || check.kind === 'unreadable'
    },
    recordRetry: claimRetryWriter(deps, target(), values.retry),
    headSha: values.headSha ?? status?.headSha,
    liveHeadSha: status?.headSha,
    // A first claim of a head nothing covered yet backs off when a review of it appeared since.
    ...(force || status?.current === true
      ? {}
      : {
          reviewedSince: async () => (await reviewStatus(deps.createIo(target()))).current === true,
        }),
  })
  if (!outcome.claimed) return status === undefined ? outcome : { ...outcome, status }
  // A follow-up keeps its claim and `--force` is a person's word; every other claim is checked.
  if (!force && !ownClaim && status !== undefined) {
    const declined = await declineIfRebaseNeeded(deps, target(), values.headSha ?? status.headSha)
    if (declined !== undefined) return declined
  }
  // The in-progress check supersedes an earlier approval of this head, so a claim without it
  // would leave that approval standing under a review that may find more.
  const checkRun = await checkRunFor(deps, target(), STARTED, values.headSha ?? status?.headSha)
  if (checkRun.status === 'failed') {
    // A follow-up keeps the claim it already holds; any other claim is given back, best effort.
    if (!ownClaim)
      await undoClaim(labelIo, await labelsFor(deps, target().repo), outcome).catch(() => undefined)
    throw new Error(`could not open the check run, so the claim was given up: ${checkRun.error}`)
  }
  return { ...outcome, checkRun }
}

/** Drops the in-progress label; `--requeue` asks again, and `run` holds a review for a person. */
export async function abortCommand(values: LoopValues, target: () => PullTarget, deps: ReviewDeps) {
  await requireValidConfig(deps, target().repo)
  const names = await labelsFor(deps, target().repo)
  // Record the retry before delivery so wait accepts our own label event.
  const withdraw =
    values.requeue === true
      ? writeAbortRequeue(deps.tracker(), target(), values.recordHead, values.retry)
      : undefined
  const labels = await abortReview(deps.createLabelIo(target()), names, {
    requeue: values.requeue === true,
    ...(values.hold === true ? { hold: true } : {}),
  }).catch((error: unknown) => {
    withdraw?.()
    throw error
  })
  const step =
    values.hold === true
      ? heldStep(values.reason ?? 'a person must post it', pullUrl(target()))
      : abortedStep(values.reason)
  return { ...labels, checkRun: await checkRunFor(deps, target(), step, values.headSha) }
}

/**
 * Closes a pull request the plan will not review: posts a skip review on the head (which `status`
 * accepts), then swaps the labels. `expectedHead` is the head the caller prepared.
 */
export async function skipCommand(
  values: LoopValues,
  target: () => PullTarget,
  deps: ReviewDeps,
  expectedHead?: string,
) {
  if (values.reason === undefined || values.reason.trim() === '') {
    throw new Error('skip needs --reason.')
  }
  await requireValidConfig(deps, target().repo)
  const { headSha, url, ...labels } = await skipPullRequest(
    deps.createIo(target()),
    deps.createLabelIo(target()),
    await labelsFor(deps, target().repo),
    values.reason,
    expectedHead,
  )
  const checkRun = await checkRunFor(deps, target(), skippedStep(values.reason, url), headSha)
  if (checkRun.status === 'failed') {
    // `status` and `claim` read the check, so a skip with no finished check does not stand yet.
    throw new Error(
      `the skip review is posted, but its check run was not completed: ${checkRun.error}`,
    )
  }
  return { skipped: true, reason: values.reason, review: url, ...labels, checkRun }
}

/** Gathers the diff, context, plan and rule sources into `--out`. */
export async function prepareCommand(
  values: LoopValues,
  target: () => PullTarget,
  deps: ReviewDeps,
) {
  if (values.out === undefined) throw new Error('prepare needs --out.')
  const requested = effort(values.effort)
  return prepareReview(deps.createPrepareIo(target()), {
    out: values.out,
    earlier: earlierFor(deps, target, values.out),
    reviewedBase: reviewedBaseFor(deps, target),
    ...(values.force === true ? { force: true } : {}),
    ...(await prepareSettingsFor(deps, target().repo)),
    ...(requested === undefined ? {} : { requested }),
    ...(values.tree === undefined ? {} : { tree: values.tree }),
    ...(values.clones === undefined ? {} : { clones: values.clones }),
  })
}

/** The standing-loop subcommands; returns undefined for any other subcommand. */
export async function runLoopCommand(
  subcommand: string,
  values: LoopValues,
  target: () => PullTarget,
  deps: ReviewDeps,
): Promise<unknown> {
  switch (subcommand) {
    case 'auth':
      return authCommand(values, deps)
    case 'settings':
      return settings(values, deps)
    case 'queue':
      return listQueueFor(deps, parseOwners(values.owner), values.repo ?? [])
    case 'claim':
      return claimCommand(values, target, deps)
    case 'abort': {
      const release = await deps.createLabelIo(target()).replyOwner?.()
      const result = await abortCommand(values, target, deps)
      await release?.()
      return result
    }
    case 'skip':
      return skipCommand(values, target, deps)
    case 'prepare':
      return prepareCommand(values, target, deps)
    case 'resolve': {
      const { owner, name } = splitRepo(target().repo)
      return { resolved: await resolveThreads(deps.runner(owner, name), values.thread ?? []) }
    }
    default:
      return undefined
  }
}
