import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

import { runGit, type RunTextCommand } from '../gh-cli/index.mts'
import type { ReviewDeps } from '../cli/deps.mts'
import { watchInterrupts, type SignalSource } from './interrupt.mts'
import { RUN_EXIT, runLine, writeLine, type RunExit, type RunLine } from './output.mts'
import { Precondition, checkPreconditions, parseFlags, preflight } from './preflight.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { movedHeadLine } from './finish.mts'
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

/** How many times one run reviews a head that moved under it before it hands the request back. */
const MAX_FOLLOW_UPS = 2

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function failure(error: unknown, base: Partial<RunLine>): RunLine {
  const reason = message(error)
  const code = error instanceof Precondition ? RUN_EXIT.precondition : RUN_EXIT.failed
  return runLine('error', code, { ...base, reason, attention: [reason] })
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
  await checkPreconditions(deps, pull.repo)
  const first = await preflight(deps, pull, flags.force)
  base.headSha = first.headSha
  if (first.noop !== undefined)
    return runLine('noop', RUN_EXIT.noop, { ...base, reason: first.noop })
  let pre = first
  base.postMerge = await deps.createIo(pull).isMerged()
  const root = values.clones ?? env.env.CODE_REVIEWER_CLONE_ROOT
  const clones = root === undefined ? undefined : resolve(root)
  const leftovers: string[] = []
  let line: RunLine | undefined
  for (let followUps = 0; line === undefined; followUps++) {
    const tree = await checkoutHead({
      repo: pull.repo,
      headSha: pre.headSha,
      clones,
      git: env.git,
      tmp: env.tmp,
      remote: env.remote,
    })
    base.tree = tree.kind
    let moved: unknown
    try {
      line = await reviewStage({
        flags: followUps === 0 ? flags : { ...flags, force: true },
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
    } catch (error) {
      if (!(error instanceof HeadMovedError)) line = failure(error, base)
      else if (followUps < MAX_FOLLOW_UPS) moved = error
      else line = await movedHeadLine(pull, deps, base, error)
    }
    const leftover = await removeTree(tree)
    if (leftover !== undefined) leftovers.push(leftover)
    // This run still holds the claim, so the new head is read without the checks that would stop
    // at its own in-progress label; the review builds on the one this machine just made.
    // A forced preflight never answers with a noop.
    if (moved !== undefined) pre = (await preflight(deps, pull, true)) as typeof first
    base.headSha = pre.headSha
  }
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
    return writeLine(await execute(values, deps, env, watch.signal, base))
  } catch (error) {
    return writeLine(failure(error, base))
  } finally {
    watch.dispose()
  }
}
