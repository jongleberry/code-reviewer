import {
  EFFORTS,
  assertPullTarget,
  reviewStatus,
  type LabelNames,
  type PullTarget,
} from '../review/index.mts'
import { requireReviewModels } from '../review/models-settings.mts'
import { parseModelOverrides } from '../review/model-overrides.mts'
import { parseMaxCost, resolveLimits } from '../review/limits-settings.mts'
import { unloadableMessage, unloadableRulePlugins } from '../review/plugins.mts'
import { resolveRulePlugins } from '../review/grant-settings.mts'
import { heldReview } from '../review/earlier-lookup.mts'
import { readClaimOptions } from '../review/requeue-record.mts'
import { swap } from '../review/label-claim-steps.mts'
import { holdStatus } from '../review/held-head.mts'
import { stoppedAtCeiling } from './preflight-ceiling.mts'
import { isAppConfigFailure, isTransientAppFailure, splitRepo } from '../gh-cli/index.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import { checkStateFor, labelsFor } from '../cli/review-settings.mts'
import { postingFinished } from '../review/check-read.mts'
import { requireValidConfig } from '../cli/config-check.mts'
import { readFocusFile } from './focus-file.mts'
import { joinAll } from '../join-all.mts'

/** A missing plugin, a bad setting, unresolvable auth or a bad flag: nothing was claimed or posted. */
export class Precondition extends Error {}

export type RunFlags = {
  pull: PullTarget
  post: 'auto' | 'hold'
  force: boolean
  /** The requester's points from `--focus`; absent without the flag. */
  focus?: string[]
}

type FlagValues = {
  repo?: string[] | undefined
  pr?: string | undefined
  post?: string | undefined
  effort?: string | undefined
  force?: boolean | undefined
  model?: string[] | undefined
  'max-cost'?: string | undefined
  focus?: string | undefined
}

/** The points of a `--focus` file; a file that cannot give any is a configuration problem. */
function focusPoints(path: string | undefined): string[] | undefined {
  if (path === undefined) return undefined
  try {
    return readFocusFile(path)
  } catch (error) {
    throw new Precondition((error as Error).message, { cause: error })
  }
}

/** Validates the flags before anything is read or written. */
export function parseFlags(values: FlagValues): RunFlags {
  const repo = values.repo?.[0]
  if (repo === undefined || values.pr === undefined) {
    throw new Precondition('--repo and --pr are required.')
  }
  const pull = { repo, pr: Number(values.pr) }
  try {
    assertPullTarget(pull)
  } catch (error) {
    throw new Precondition((error as Error).message, { cause: error })
  }
  const post = values.post ?? 'auto'
  if (post !== 'auto' && post !== 'hold') throw new Precondition('--post must be auto or hold.')
  if (values.effort !== undefined && !EFFORTS.some((effort) => effort === values.effort)) {
    throw new Precondition(`--effort must be one of ${EFFORTS.join(', ')}.`)
  }
  try {
    parseModelOverrides(values.model ?? [])
    parseMaxCost(values['max-cost'])
  } catch (error) {
    throw new Precondition((error as Error).message, { cause: error })
  }
  const focus = focusPoints(values.focus)
  return { pull, post, force: values.force === true, ...(focus === undefined ? {} : { focus }) }
}

/** Check auth, settings and plugins before a claim. Only reviews supply model flags. */
export async function checkPreconditions(
  deps: ReviewDeps,
  repo: string,
  model?: string[],
): Promise<void> {
  // First: the App must work for this repository (no gh fallback); a transient failure stays plain.
  const { owner, name } = splitRepo(repo)
  try {
    await deps.checkInstallation(owner, name)
  } catch (error) {
    if (isAppConfigFailure(error)) throw new Precondition(error.message, { cause: error })
    throw error
  }
  const failure = async (): Promise<string | undefined> => {
    const target = await requireValidConfig(deps, repo)
    if (model) resolveLimits(deps.configs(), repo)
    if (model) requireReviewModels(deps.configs(), repo, target.config, parseModelOverrides(model))
    deps.learnings(repo)
    const { installs } = await deps.pluginInfo()
    const { names } = resolveRulePlugins(deps.configs(), repo, target.config)
    const missing = unloadableRulePlugins(installs, names)
    if (missing.length > 0) return unloadableMessage(missing)
    const { loginError } = await deps.authIdentity()
    return loginError
  }
  let reason: string | undefined
  try {
    reason = await failure()
  } catch (error) {
    if (isTransientAppFailure(error)) throw error // a runtime failure, not config
    reason = error instanceof Error ? error.message : String(error)
  }
  if (reason !== undefined) throw new Precondition(reason)
}

export type Preflight =
  | { noop: string; headSha: string; problem?: string }
  | {
      noop?: undefined
      headSha: string
      names: LabelNames
      labels: string[]
      /** Set when the head was reviewed under another description: the hash of the one now, which names the run directory so the earlier review's stays. */
      description?: string
      /** Set when the head's review stands (marker current) but its check never finished: names a fresh run directory, so the posted review's files stay. */
      rerun?: string
    }

/** A held or unposted review covers this head even if a hold restored the request label. */
export async function preflight(
  deps: ReviewDeps,
  pull: PullTarget,
  force: boolean,
  /** A follow-up run holds the in-progress label itself: only that check is skipped, every other gate applies. */
  ownClaim = false,
): Promise<Preflight> {
  const names = await labelsFor(deps, pull.repo)
  const reads = [reviewStatus(deps.createIo(pull)), deps.createLabelIo(pull).labels()] as const
  const [status, labels] = await joinAll(reads)
  const { headSha } = status
  if (force) return { headSha, names, labels }
  // A changed description is requested again. A review covers its head only once its check
  // finished (as in `claim`): no check or an open one is reviewed again, an unreadable one is an error.
  const sameHead = status.current && !status.descriptionChanged
  const busy = !ownClaim && labels.includes(names.processing)
  const check = sameHead || busy ? await checkStateFor(deps, pull, headSha) : undefined
  if (sameHead && check?.kind === 'unreadable') {
    throw new Error(
      `could not read the check run at ${headSha}, so whether it is reviewed is unknown: ${check.reason}`,
    )
  }
  const diagnostic =
    busy && (check?.kind === 'none' || check?.kind === 'completed')
      ? {
          problem: `${names.processing} has no active check on this head; verify the claim before clearing it`,
        }
      : {}
  if (sameHead && check && postingFinished(check)) {
    const retry = readClaimOptions(deps.tracker(), pull)
    // Leave other claims and holds alone. A follow-up releases its own claim.
    const answered = ownClaim || (labels.includes(names.requested) && !busy)
    if (answered && !labels.includes(names.held)) {
      const done = ownClaim ? [names.requested, names.processing] : [names.requested]
      await swap(deps.createLabelIo(pull), [], done)
    }
    retry?.finish()
    const noop = `head already reviewed (verdict ${String(status.verdict)})`
    return { headSha, noop, ...diagnostic }
  }
  if (busy) return { headSha, noop: 'already in progress', ...diagnostic }
  const waiting = heldReview(deps.tracker(), { repo: pull.repo, pr: pull.pr, headSha })
  if (waiting !== undefined) {
    return { headSha, noop: `an unposted review of this head waits in ${waiting}` }
  }
  const stopped = stoppedAtCeiling(deps, pull, headSha)
  if (stopped !== undefined) {
    return {
      headSha,
      noop: `an earlier review of this head stopped: ${stopped}; --force reviews it again`,
    }
  }
  // A hold on an older head is stale: the new head is reviewed and the claim clears the label.
  if (labels.includes(names.held)) {
    const hold = await holdStatus(deps.createLabelIo(pull), names, headSha)
    if (!hold.stale) return { headSha, noop: hold.reason }
  }
  return {
    headSha,
    names,
    labels,
    ...(status.descriptionChanged ? { description: status.description } : {}),
    ...(sameHead ? { rerun: deps.tracker().now().getTime().toString(36) } : {}),
  }
}
