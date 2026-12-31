import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { dispatchRound, failedLine } from '../dispatch/dispatch.mts'
import type { DispatchIo, RunRequest } from '../dispatch/types.mts'
import { processLockEnv, takeDispatchLock, type LockEnv } from '../dispatch/lock.mts'
import { parkedRequests, parkRequest } from '../review/park-record.mts'
import { resolveLimits } from '../review/limits-settings.mts'
import { ExecError } from '../review/benchmark/exec.mts'
import { RUN_EXIT, type RunExit, type RunLine } from '../run/output.mts'
import { Precondition } from '../run/preflight.mts'
import { gapMarkerPath } from '../wait/gap.mts'
import { cliEntry, DEFAULT_CURSOR_NAME } from './command-wait.mts'
import { machineProblems } from './config-check.mts'
import type { ReviewDeps } from './deps.mts'
import { parseJobs } from './jobs.mts'
import { parseOwners } from './owners.mts'
import { listQueueFor } from './queue.mts'

export type DispatchValues = {
  owner?: string | undefined
  sweep?: boolean | undefined
  queue?: boolean | undefined
  timeout?: string | undefined
  jobs?: string | undefined
  'cursor-name'?: string | undefined
  'ignore-sender'?: string[] | undefined
  label?: string[] | undefined
}

const CLI_ENTRY = cliEntry(import.meta.url)

/** A child prints one JSON line even when it exits non-zero; its stdout is that line. */
async function childLine(deps: ReviewDeps, args: string[]): Promise<unknown> {
  try {
    return JSON.parse(await deps.exec(process.execPath, [CLI_ENTRY, ...args]))
  } catch (error) {
    if (error instanceof ExecError && error.stdout.trim() !== '') return JSON.parse(error.stdout)
    throw error
  }
}

function waitArgs(values: DispatchValues): string[] {
  return [
    'wait',
    '--owner',
    values.owner as string,
    ...(values.timeout === undefined ? [] : ['--timeout', values.timeout]),
    ...(values['cursor-name'] === undefined ? [] : ['--cursor-name', values['cursor-name']]),
    ...(values['ignore-sender'] ?? []).flatMap((login) => ['--ignore-sender', login]),
    ...(values.label ?? []).flatMap((name) => ['--label', name]),
    // dispatch drops a parked record itself, once a run has finished the request.
    '--keep-parked',
  ]
}

const runArgs = (request: RunRequest): string[] => [
  'run',
  '--repo',
  request.repo,
  '--pr',
  String(request.pr),
  ...(request.post === undefined ? [] : ['--post', request.post]),
  ...(request.force === true ? ['--force'] : []),
]

/**
 * Reviews to run at once: `--jobs`, else the lowest `limits.reviewJobs` among the owners, because
 * they share this machine. A problem in an owner's file stops the round, so a mistyped limit never
 * falls back to the default.
 */
function reviewJobs(values: DispatchValues, deps: ReviewDeps, owners: readonly string[]): number {
  const problems = owners.flatMap((owner) => machineProblems(deps, owner))
  if (problems.length > 0) throw new Precondition(`settings invalid: ${problems.join('; ')}`)
  try {
    return (
      parseJobs(values.jobs) ??
      Math.min(...owners.map((owner) => resolveLimits(deps.configs(), owner).reviewJobs))
    )
  } catch (error) {
    throw new Precondition((error as Error).message)
  }
}

/** The real children, queue and outbox directory. */
export function createDispatchIo(values: DispatchValues, deps: ReviewDeps): DispatchIo {
  const tracker = deps.tracker()
  const failuresPath = join(tracker.dir, 'dispatch-wait-failures')
  const parkedKeys = (keep: (parked: ReturnType<typeof parkedRequests>[number]) => boolean) =>
    new Set(
      parkedRequests(tracker)
        .filter(keep)
        .map((parked) => `${parked.repo.toLowerCase()}#${parked.pr}`),
    )
  return {
    wait: async () =>
      (await childLine(deps, waitArgs(values))) as Awaited<ReturnType<DispatchIo['wait']>>,
    queue: () => listQueueFor(deps, parseOwners(values.owner), []),
    gapSwept: () => {
      const path = gapMarkerPath(tracker.dir, values['cursor-name'] ?? DEFAULT_CURSOR_NAME)
      if (tracker.read(path)) tracker.write(path, '')
    },
    parkedHolds: () => parkedKeys((parked) => parked.post === 'hold'),
    parkedWaiting: () => parkedKeys((parked) => Date.parse(parked.until) > tracker.now().getTime()),
    releaseParked: (request) => {
      for (const parked of parkedRequests(tracker))
        if (parked.repo.toLowerCase() === request.repo.toLowerCase() && parked.pr === request.pr)
          tracker.write(parked.path, '')
    },
    deferParked: (request, until) => {
      for (const parked of parkedRequests(tracker))
        if (parked.repo.toLowerCase() === request.repo.toLowerCase() && parked.pr === request.pr)
          parkRequest(tracker, request, until)
    },
    waitFailures: () => Number(tracker.read(failuresPath) ?? 0) || 0,
    setWaitFailures: (count) => tracker.write(failuresPath, String(count)),
    sleep: (ms, signal) => sleep(ms, undefined, { signal }),
    run: async (request) => {
      try {
        return (await childLine(deps, runArgs(request))) as RunLine
      } catch (error) {
        return failedLine(request, `run printed no result: ${(error as Error).message}`)
      }
    },
    outbox: (name, text) => {
      const path = join(tracker.dir, 'outbox', name)
      tracker.write(path, text)
      return path
    },
    now: () => tracker.now(),
  }
}

/**
 * `code-reviewer dispatch`: one round of the review loop that the agent and a daemon share
 * (docs/dispatch.md). It holds the machine's dispatch lock for the round and prints one status line.
 */
export async function runDispatchCommand(
  values: DispatchValues,
  deps: ReviewDeps,
  io: DispatchIo = createDispatchIo(values, deps),
  lockEnv: LockEnv = processLockEnv(),
): Promise<RunExit> {
  let release: (() => void) | undefined
  try {
    const owners = parseOwners(values.owner)
    if (owners.length === 0)
      throw new Precondition('dispatch needs --owner (a login, or a comma list).')
    if (values.sweep === true && values.queue === true)
      throw new Precondition('--sweep and --queue are two ways to sweep: give one.')
    const jobs = reviewJobs(values, deps, owners)
    release = takeDispatchLock(deps.tracker().dir, lockEnv)
    const mode = values.sweep === true ? 'start' : values.queue === true ? 'queue' : 'wait'
    const status = await dispatchRound({ mode, jobs }, io)
    process.stdout.write(`${JSON.stringify(status)}\n`)
    return status.exitCode
  } catch (error) {
    const exitCode = error instanceof Precondition ? RUN_EXIT.precondition : RUN_EXIT.failed
    process.stdout.write(
      `${JSON.stringify({ outcome: 'error', exitCode, error: (error as Error).message })}\n`,
    )
    return exitCode
  } finally {
    release?.()
  }
}
