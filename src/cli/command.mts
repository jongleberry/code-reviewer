import pkg from '../../package.json' with { type: 'json' }
import { needsCheck, reviewStatus, numberDiff, settle, type PullTarget } from '../review/index.mts'
import { createCommandRunner, takeRetryCount, takeStalledCalls } from '../gh-cli/index.mts'
import { checkPlugins } from '../review/plugins.mts'
import { reportCommand, reviewCommand } from './command-review.mts'
import { contextCommand } from './command-context.mts'
import { doctorCommand } from './command-doctor.mts'
import { NEEDS_APP, NEEDS_IDENTITY, requireApp } from './command-auth.mts'
import { runRepliesCommand } from './command-replies.mts'
import { runWaitCommand, waitUsageFailure } from './command-wait.mts'
import { runDispatchCommand } from './command-dispatch.mts'
import { runFinalReviewCommand } from './command-final-review.mts'
import { runLazyBench } from './command-lazy-bench.mts'
import { runLoopCommand } from './command-loop.mts'
import { runPrCommand } from './command-pr.mts'
import { postAndRelease } from './command-post.mts'
import { requireValidConfig } from './config-check.mts'
import { checkStateFor } from './review-settings.mts'
import { createDefaultDeps, type ReviewDeps } from './deps.mts'
import { explainCommand, trackerCommand } from './command-tracker.mts'
import { runCommand, usageFailure } from '../run/command.mts'
import { digestCommand, lockedOutcomes } from '../outcomes/command.mts'
import { assertSingleOwner } from './owners.mts'
import { parse } from './parse.mts'
import { REVIEW_USAGE } from './usage.mts'

/** Bounds each git call of `outcomes`, a fetch from origin included. */
const OUTCOMES_GIT_TIMEOUT_MS = 120_000

export type { ReviewDeps } from './deps.mts'

const SUBCOMMANDS =
  'post, diff, status, auth, settings, queue, claim, abort, skip, prepare, review, run, context, report, resolve, plugins, tracker, explain, outcomes, doctor, bench, bench-verifier, bench-selection, bench-context, bench-focus, bench-results, bench-replies, bench-learnings, replies, wait, dispatch, final-review, or pr'

function target(values: { repo?: string[] | undefined; pr?: string | undefined }): PullTarget {
  const repo = values.repo?.[0]
  if (repo === undefined || values.pr === undefined)
    throw new Error('--repo and --pr are required.')
  return { repo, pr: Number(values.pr) }
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

async function run(
  subcommand: string | undefined,
  args: string[],
  deps: ReviewDeps,
): Promise<number> {
  if (subcommand === '--version' || subcommand === '-v') {
    process.stdout.write(pkg.version + '\n')
    return 0
  }
  if (subcommand === 'help' || subcommand === '--help' || subcommand === '-h') {
    process.stdout.write(REVIEW_USAGE)
    return 0
  }
  const digest = subcommand === 'outcomes' && args[0] === 'digest'
  const flag = args.find((arg) => arg === '--' || arg === '--help' || arg === '-h')
  if (subcommand !== 'pr' && (flag === '--help' || flag === '-h')) {
    const command = digest ? 'outcomes digest' : subcommand
    const prefix = `code-reviewer ${command}`
    const lines = REVIEW_USAGE.split('\n').filter(
      (line) => line === prefix || line.startsWith(`${prefix} `),
    )
    if (lines.length > 0) {
      process.stdout.write(lines.join('\n') + '\n')
      return 0
    }
  }
  if (subcommand === 'final-review') return runFinalReviewCommand(args, deps)
  if (subcommand === 'pr') return runPrCommand(args, deps)
  if (subcommand === 'bench') return deps.runBench(args)
  if (subcommand === 'bench-verifier') return deps.runVerifierBench(args)
  if (subcommand === 'bench-selection') return deps.runSelectionBench(args)
  if (subcommand === 'bench-context') return deps.runContextBench(args)
  if (subcommand === 'bench-focus') return deps.runFocusBench(args)
  const lazy = await runLazyBench(subcommand, args)
  if (lazy !== undefined) return lazy
  const values = parse(digest ? args.slice(1) : args)
  if (subcommand === undefined) throw new Error(`give a subcommand: ${SUBCOMMANDS}.`)
  if (subcommand !== 'queue' && subcommand !== 'wait' && subcommand !== 'dispatch')
    assertSingleOwner(values.owner)
  if (!digest && NEEDS_APP.has(subcommand)) {
    await requireApp(values, deps, NEEDS_IDENTITY.has(subcommand), subcommand === 'outcomes')
  }
  if (subcommand === 'plugins') {
    const result = checkPlugins(await deps.listPlugins(), values.require ?? [])
    print(result)
    return result.missing.length === 0 ? 0 : 1
  }
  if (subcommand === 'tracker') {
    const { output, problems } = trackerCommand(values, deps.tracker())
    for (const problem of problems) process.stderr.write(`code-reviewer: ${problem}\n`)
    process.stdout.write(output)
    return 0
  }
  if (subcommand === 'outcomes') {
    if (digest) {
      print(digestCommand(values, deps.tracker()))
      return 0
    }
    const io = {
      run: (owner: string, repo: string) => deps.runner(owner, repo),
      // A fetch from a stalled origin must not hold the outcomes marker or the sweep's deadline.
      git: createCommandRunner('git', undefined, undefined, OUTCOMES_GIT_TIMEOUT_MS),
      findClone: deps.findClone(values.clones),
      learnings: (repo: string) => deps.learnings(repo),
    }
    const { summary, messages } = await lockedOutcomes(values, deps.tracker(), io)
    for (const message of messages) process.stderr.write(`code-reviewer: ${message}\n`)
    print(summary)
    return 0
  }
  if (subcommand === 'explain') {
    process.stdout.write(explainCommand(values, deps.tracker()))
    return 0
  }
  if (subcommand === 'doctor') return doctorCommand(values, deps)
  if (subcommand === 'report') {
    print(reportCommand(values))
    return 0
  }
  if (subcommand === 'run') return runCommand(values, deps)
  if (subcommand === 'replies') return runRepliesCommand(values, deps)
  if (subcommand === 'wait') return runWaitCommand(values, deps)
  if (subcommand === 'dispatch') return runDispatchCommand(values, deps)
  if (subcommand === 'context') return contextCommand(values, deps)
  if (subcommand === 'review') {
    const result = await reviewCommand(values, target(values), deps)
    print(result.summary)
    return result.ok ? 0 : 1
  }
  const loop = await runLoopCommand(subcommand, values, () => target(values), deps)
  if (loop !== undefined) {
    print(loop)
    return typeof loop === 'object' && loop !== null && 'installationError' in loop ? 1 : 0
  }
  const pull = target(values)
  const io = deps.createIo(pull)
  switch (subcommand) {
    case 'post': {
      const printed = await postAndRelease(values, pull, deps)
      process.stdout.write(`${JSON.stringify(printed)}\n`)
      // The review is out, but without its completed check `status` does not pass it: say so in the exit code.
      return printed.checkProblem === undefined ? 0 : 1
    }
    case 'diff':
      process.stdout.write(numberDiff(await io.diff()))
      return 0
    case 'status': {
      // The check name comes from the config, so an invalid config stops here, as in every command.
      await requireValidConfig(deps, pull.repo)
      const found = await reviewStatus(io)
      // The verdict is the trusted marker's. The check at the head says posting finished there and
      // no later claim superseded it: a claim opens a new in-progress check, so approval does not outlive it.
      const check = needsCheck(found)
        ? await checkStateFor(deps, pull, found.headSha)
        : ({ kind: 'none' } as const)
      const status = { ...found, ...settle(found, check) }
      print(status)
      return status.approved || status.skipped ? 0 : 1
    }
    default:
      throw new Error(`give a subcommand: ${SUBCOMMANDS}.`)
  }
}

export async function runReviewCommand(
  args: string[],
  deps: ReviewDeps = createDefaultDeps(),
): Promise<number> {
  try {
    return await run(args[0], args.slice(1), deps)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    if (args[0] === 'run' || args[0] === 'wait')
      return (args[0] === 'run' ? usageFailure : waitUsageFailure)(reason)
    process.stderr.write(`code-reviewer: ${reason}\n`)
    return 2
  } finally {
    for (const stall of takeStalledCalls()) {
      process.stderr.write(`code-reviewer: warning: ${stall}.\n`)
    }
    const retries = takeRetryCount()
    if (retries > 0) {
      process.stderr.write(
        `code-reviewer: warning: ${retries} GitHub ${retries === 1 ? 'call was' : 'calls were'} retried after transient failures.\n`,
      )
    }
  }
}
