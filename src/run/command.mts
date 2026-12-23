import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

import { runGit, takeStalledCalls, type RunTextCommand } from '../gh-cli/index.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import { watchInterrupts, type SignalSource } from './interrupt.mts'
import { RUN_EXIT, runLine, writeLine, type RunExit, type RunLine } from './output.mts'
import { Precondition, checkPreconditions, parseFlags, preflight } from './preflight.mts'
import { retryFor } from './request-focus.mts'
import { LostClaimReleaseError } from '../review/label-claim-steps.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { requeueLine } from './finish.mts'
import { parkedLine } from './park.mts'
import { cancelOldHead, MAX_FOLLOW_UPS, nextPass } from './follow-up.mts'
import { reviewStage } from './stage.mts'
import { checkoutHead, type Tree } from './tree.mts'

export type RunValues = {
  repo?: string[] | undefined
  pr?: string | undefined
  post?: string | undefined
  effort?: string | undefined
  force?: boolean | undefined
  jobs?: string | undefined
  model?: string[] | undefined
  'max-cost'?: string | undefined
  quiet?: boolean | undefined
  clones?: string | undefined
  /** A file of points the requester wants checked, one per line. */
  focus?: string | undefined
}

/** The machine around the command, replaceable in a test. */
export type RunEnv = {
  env: Record<string, string | undefined>
  /** Where the temporary checkout goes. */
  tmp: string
  git: RunTextCommand
  remote: (repo: string) => string
  signals: SignalSource
}

export function defaultRunEnv(): RunEnv {
  return {
    env: process.env,
    tmp: tmpdir(),
    git: runGit,
    remote: (repo) => `https://github.com/${repo}.git`,
    signals: process,
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function failure(error: unknown, base: Partial<RunLine>): RunLine {
  const reason = message(error)
  const code = error instanceof Precondition ? RUN_EXIT.precondition : RUN_EXIT.failed
  return runLine('error', code, { ...base, reason, attention: [reason] })
}

/** Adds the calls stopped at their time limit. One that ended the run is also its `reason`, so in `attention`. */
function withStalls(line: RunLine): RunLine {
  return { ...line, problems: [...line.problems, ...takeStalledCalls()] }
}

/** The line for a flag the command could not even parse. */
export function usageFailure(reason: string): RunExit {
  return writeLine(failure(new Precondition(reason), {}))
}

async function removeTree(tree: Tree): Promise<string | undefined> {
  try {
    await tree.remove()
    return undefined
  } catch (error) {
    return `could not remove the checkout ${tree.path}: ${message(error)}`
  }
}

async function execute(
  values: RunValues,
  deps: ReviewDeps,
  env: RunEnv,
  signal: AbortSignal,
  base: Partial<RunLine>,
): Promise<RunLine> {
  const flags = parseFlags(values)
  const { pull } = flags
  Object.assign(base, { repo: pull.repo, pr: pull.pr })
  await checkPreconditions(deps, pull.repo, values.model ?? [])
  const first = await preflight(deps, pull, flags.force)
  base.headSha = first.headSha
  if (first.noop !== undefined)
    return runLine('noop', RUN_EXIT.noop, {
      ...base,
      reason: first.noop,
      ...(first.problem ? { problems: [first.problem] } : {}),
    })
  const retry = first.labels.includes(first.names.requested)
    ? await retryFor(deps, pull, first.names.requested)
    : undefined
  if (retry?.hold) flags.post = 'hold'
  if (retry?.focusPoints && !flags.focus) flags.focus = [...retry.focusPoints]
  // A limit in force parks the request without a claim, a checkout or a model call; `--force` is a
  // person's word that it should run, such as after a fallback candidate was configured.
  const parked = flags.force ? undefined : await parkedLine(pull, deps, base, first, flags.post)
  if (parked !== undefined) return parked
  let pre = first
  base.postMerge = await deps.createIo(pull).isMerged()
  const root = values.clones ?? env.env.CODE_REVIEWER_CLONE_ROOT
  const clones = root === undefined ? undefined : resolve(root)
  const leftovers: string[] = []
  let line: RunLine | undefined
  // Whether this run holds the in-progress claim: a move found before the claim leaves none.
  let held = false
  for (let followUps = 0; line === undefined; followUps++) {
    let tree: Tree | undefined
    let staged = false
    try {
      if (followUps > 0) {
        const next = await nextPass(deps, pull, { held, force: flags.force, pre, base })
        if ('line' in next) line = next.line
        else pre = next.pre
      }
      if (line === undefined) {
        tree = await checkoutHead({
          repo: pull.repo,
          headSha: pre.headSha,
          clones,
          git: env.git,
          tmp: env.tmp,
          remote: env.remote,
        })
        base.tree = tree.kind
        if (followUps > 0 && held) await cancelOldHead(deps, pull, base.headSha as string)
        base.headSha = pre.headSha
        staged = true
        line = await reviewStage({
          flags,
          ownClaim: followUps > 0 && held,
          pre,
          deps,
          tree,
          clones,
          jobs: values.jobs,
          model: values.model,
          limits: { 'max-cost': values['max-cost'], quiet: values.quiet },
          effort: values.effort,
          signal,
          base,
        })
      }
    } catch (error) {
      // A moved head under the limit leaves `line` unset: the next pass reviews the new head.
      if (error instanceof HeadMovedError) {
        held = error.claimed
        if (followUps >= MAX_FOLLOW_UPS) {
          line = await requeueLine(flags, deps, base, error, 'the head kept moving')
        }
      } else if (error instanceof LostClaimReleaseError) {
        // A requeue would clear the hold that replaced our claim.
        line = failure(error, base)
      } else if (followUps > 0 && (!staged || held)) {
        // Setup failed, or the follow-up's claim step threw while this run still holds the claim.
        line = await requeueLine(flags, deps, base, error, 'the moved head could not be set up')
      } else line = failure(error, base)
    }
    const leftover = tree === undefined ? undefined : await removeTree(tree)
    if (leftover !== undefined) leftovers.push(leftover)
  }
  if (line.outcome === 'posted' || line.outcome === 'held') retry?.finish()
  if (leftovers.length === 0) return line
  return {
    ...line,
    problems: [...line.problems, ...leftovers],
    attention: [...line.attention, ...leftovers],
  }
}

/**
 * `code-reviewer run`: one unattended review of a pull request, from claim to post or hold, that
 * prints one JSON line and exits with a code a caller can branch on (see `RUN_EXIT`).
 */
export async function runCommand(
  values: RunValues,
  deps: ReviewDeps,
  env: RunEnv = defaultRunEnv(),
): Promise<RunExit> {
  const watch = watchInterrupts(env.signals)
  const base: Partial<RunLine> = {}
  try {
    return writeLine(withStalls(await execute(values, deps, env, watch.signal, base)))
  } catch (error) {
    return writeLine(withStalls(failure(error, base)))
  } finally {
    watch.dispose()
  }
}
