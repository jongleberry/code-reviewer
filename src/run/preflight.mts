import {
  EFFORTS,
  assertPullTarget,
  reviewStatus,
  type LabelNames,
  type PullTarget,
} from '../review/index.mts'
import { parseModelOverrides } from '../review/model-overrides.mts'
import { parseMaxCost } from '../review/limits-settings.mts'
import { CEILING_REACHED } from '../review/step-watch.mts'
import { unloadableMessage, unloadableRulePlugins } from '../review/plugins.mts'
import { resolveRulePlugins } from '../review/grant-settings.mts'
import { heldReview } from '../review/earlier-lookup.mts'
import { swap } from '../review/label-claim-steps.mts'
import { holdStatus } from '../review/held-head.mts'
import { foldRows, readRows } from '../tracker/store.mts'
import { isAppConfigFailure, splitRepo } from '../gh-cli/index.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import { labelsFor } from '../cli/review-settings.mts'
import { requireValidConfig } from '../cli/config-check.mts'
import { readFocusFile } from './focus-file.mts'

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

/**
 * Fails fast, before any claim: the machine config and the repository's own file have no
 * problems, every configured rule plugin is enabled at user scope (where a headless run loads it),
 * and auth resolves (under the App: it is installed for the repository and its own login resolves).
 */
export async function checkPreconditions(deps: ReviewDeps, repo: string): Promise<void> {
  // First, before any read: with the App configured, it must work for this repository. The gh
  // login is never a fallback, and a transient GitHub failure stays a plain failure.
  const { owner, name } = splitRepo(repo)
  try {
    await deps.checkInstallation(owner, name)
  } catch (error) {
    if (isAppConfigFailure(error)) throw new Precondition(error.message, { cause: error })
    throw error
  }
  const failure = async (): Promise<string | undefined> => {
    const target = await requireValidConfig(deps, repo)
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
    reason = error instanceof Error ? error.message : String(error)
  }
  if (reason !== undefined) throw new Precondition(reason)
}

/** The tracked reason a review of this head stopped at the cost ceiling; only `--force` retries it. */
function stoppedAtCeiling(deps: ReviewDeps, pull: PullTarget, headSha: string): string | undefined {
  const row = foldRows(readRows(deps.tracker()).rows).find(
    (candidate) =>
      candidate.repo.toLowerCase() === pull.repo.toLowerCase() &&
      candidate.pr === pull.pr &&
      candidate.head === headSha &&
      candidate.state === 'failed' &&
      candidate.reason?.startsWith(CEILING_REACHED) === true,
  )
  return row?.reason ?? undefined
}

export type Preflight =
  | { noop: string; headSha: string }
  | {
      noop?: undefined
      headSha: string
      names: LabelNames
      labels: string[]
      /** Set when the head was reviewed under another description: the hash of the one now, which names the run directory so the earlier review's stays. */
      description?: string
    }

/**
 * Reads only: whether another session already holds the pull request or a review already covers
 * its head. A held or unposted review of this head is not reviewed again, which also keeps the
 * request label a hold put back (before the held label) from starting a loop.
 */
export async function preflight(
  deps: ReviewDeps,
  pull: PullTarget,
  force: boolean,
  /** A follow-up run holds the in-progress label itself: only that check is skipped, every other gate applies. */
  ownClaim = false,
): Promise<Preflight> {
  const names = await labelsFor(deps, pull.repo)
  const [status, labels] = await Promise.all([
    reviewStatus(deps.createIo(pull)),
    deps.createLabelIo(pull).labels(),
  ])
  const { headSha } = status
  const changed = status.descriptionChanged ? { description: status.description } : {}
  if (force) return { headSha, names, labels, ...changed }
  // A head already reviewed whose description changed since is requested again: it is reviewed.
  if (status.current && !status.descriptionChanged) {
    // A re-request on a head already reviewed is answered by restoring what the review left:
    // the completed label and, for an approval, the approval label. A hold or a run in progress
    // is left alone.
    // A follow-up run holds the in-progress label itself and claimed away the completion, so it
    // always restores it and gives its own claim back in the same swap.
    const answered =
      ownClaim || (labels.includes(names.requested) && !labels.includes(names.processing))
    if (answered && !labels.includes(names.held)) {
      const restore = [names.completed, ...(status.verdict === 'Approve' ? [names.approval] : [])]
      const done = ownClaim ? [names.requested, names.processing] : [names.requested]
      await swap(deps.createLabelIo(pull), restore, done)
    }
    return { headSha, noop: `head already reviewed (verdict ${String(status.verdict)})` }
  }
  if (!ownClaim && labels.includes(names.processing)) {
    return { headSha, noop: 'already in progress' }
  }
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
  // Another machine's hold has no tracker row here; the label is what says a person has it.
  // A hold on an older head is stale: the new head is reviewed and the claim clears the label.
  if (labels.includes(names.held)) {
    const hold = await holdStatus(deps.createLabelIo(pull), names, headSha)
    if (!hold.stale) return { headSha, noop: hold.reason }
  }
  return { headSha, names, labels, ...changed }
}
