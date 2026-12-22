import { join } from 'node:path'

import type { QueueEntry } from '../review/index.mts'
import { postText } from '../run/finish.mts'
import { RUN_EXIT, type RunLine } from '../run/output.mts'
import { isRetryable } from './classify.mts'
import { MAX_CONCURRENT, type DispatchIo, type RunRequest } from './types.mts'

export const keyOf = (pull: { repo: string; pr: number }) => `${pull.repo.toLowerCase()}#${pull.pr}`

/**
 * The requests a sweep takes from the queue: requested pull requests, and held ones this machine
 * has no review for (`run` declines a current hold, and clears one whose head moved). In-progress
 * entries belong to a live review unless this is the start-up sweep, and even then a fresh claim
 * (`freshClaims`) is left alone. A request parked under `--post hold` keeps that mode: the caller
 * passes `parkedHolds` (the `repo#pr` keys of the parked records, which dispatch reads itself).
 */
export function sweepRequests(
  entries: readonly QueueEntry[],
  takeInProgress: boolean,
  parkedHolds: ReadonlySet<string>,
  now: Date,
) {
  return entries.flatMap((entry): RunRequest[] => {
    const base: RunRequest = {
      repo: entry.repo,
      pr: entry.pr,
      headSha: entry.headSha,
      ...(parkedHolds.has(keyOf(entry)) ? { post: 'hold' as const } : {}),
    }
    if (entry.state === 'requested') return [base]
    if (entry.state === 'held') return entry.runDir === undefined ? [base] : []
    return takeInProgress && !isFresh(entry, now) ? [{ ...base, force: true }] : []
  })
}

/**
 * The `incomplete` holds this machine has: the loop's to cover, so every sweep lists them again, or
 * a restart or an outage would lose them. `line` is what a held run's outbox file gives the loop;
 * a rule in `held` besides `incomplete` means the review also waits for a person. One covered and
 * waiting for a person is left alone, as any other hold a person must read is.
 */
export function takeovers(entries: readonly QueueEntry[]) {
  return entries.flatMap((entry) => {
    const { incomplete, runDir, held = [], covered } = entry
    if (incomplete === undefined || runDir === undefined) return []
    const others = held.filter((rule) => rule !== 'incomplete')
    if (covered && others.length > 0) return []
    const reason = [
      `incomplete: ${incomplete.join('; ')}`,
      ...(others.length > 0 ? [`also held by ${others.join(', ')}: waits for a person`] : []),
      ...(covered ? ['the gap is recorded as covered'] : []),
    ].join('; ')
    const explainPath = join(runDir, 'explain.md')
    const postCommand = postText(entry, entry.headSha, runDir)
    return [{ entry, line: { runDir, held, reason, explainPath, postCommand } }]
  })
}

/** An in-progress claim younger than this may belong to a `run` that outlived its dispatcher. */
export const FRESH_CLAIM_MS = 30 * 60 * 1000

/** Whether the pull request changed lately: a live review's claim label and check touch it. */
const isFresh = (entry: QueueEntry, now: Date) =>
  now.getTime() - Date.parse(entry.updatedAt) < FRESH_CLAIM_MS

/** The in-progress entries a start-up sweep leaves alone because their claim is still fresh. */
export const freshClaims = (entries: readonly QueueEntry[], now: Date) =>
  entries.filter((entry) => entry.state === 'in-progress' && isFresh(entry, now))

/** `lines` holds every attempt's line in order; `line` is the last. */
export type Finished = { request: RunRequest; line: RunLine; lines: RunLine[]; attempts: number }

/** One run, and a second when the first failed in a way a retry can fix. */
async function runWithRetry(request: RunRequest, io: DispatchIo): Promise<Finished> {
  const first = await io.run(request)
  if (!isRetryable(first)) return { request, line: first, lines: [first], attempts: 1 }
  const second = await io.run(request)
  return { request, line: second, lines: [first, second], attempts: 2 }
}

/**
 * Runs the chains with at most `MAX_CONCURRENT` at once, calling `onFinished` as each run ends. A
 * chain is one pull request or one stack: its members run one after another, bottom-up. A
 * configuration problem (exit 12) stops new runs; the requests that never started are returned.
 */
export async function runChains(
  chains: RunRequest[][],
  io: DispatchIo,
  onFinished: (finished: Finished) => void,
): Promise<RunRequest[]> {
  const pending = [...chains]
  const started = new Set<string>()
  let stopped = false
  const failures: unknown[] = []
  const worker = async () => {
    try {
      for (let chain = pending.shift(); chain !== undefined; chain = pending.shift()) {
        for (const request of chain) {
          if (stopped) return
          started.add(keyOf(request))
          const result = await runWithRetry(request, io)
          onFinished(result)
          if (result.line.exitCode === RUN_EXIT.precondition) stopped = true
        }
      }
    } catch (error) {
      // Stop scheduling, but let the runs already started finish before the failure surfaces.
      stopped = true
      failures.push(error)
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT, chains.length) }, worker))
  if (failures.length > 0) throw failures[0]
  return chains.flat().filter((request) => !started.has(keyOf(request)))
}

/**
 * Groups requests into chains: a stack's requested members bottom-up, every other pull request
 * alone. Every request of a repository in `unordered` (its stack order could not be read) joins one
 * chain, so a member of a possible stack never runs beside the one it sits on.
 */
export function chainsOf(
  requests: readonly RunRequest[],
  stacks: ReadonlyMap<string, NonNullable<QueueEntry['stack']>>,
  unordered: ReadonlySet<string>,
): RunRequest[][] {
  const groups = new Map<string, { position: number; request: RunRequest }[]>()
  for (const request of requests) {
    const repo = request.repo.toLowerCase()
    const stack = stacks.get(keyOf(request))
    const group = unordered.has(repo)
      ? repo
      : stack === undefined
        ? keyOf(request)
        : `${repo}#stack${stack.root}`
    const members = groups.get(group) ?? []
    groups.set(group, [...members, { position: stack?.position ?? 0, request }])
  }
  return [...groups.values()].map((members) =>
    members.toSorted((a, b) => a.position - b.position).map((member) => member.request),
  )
}

/**
 * A request keeps the hold its parked record saved, whether or not that record is due: a label
 * event that arrives while the record waits builds the request without `post`.
 */
export const withSavedHolds = (requests: RunRequest[], held: ReadonlySet<string>): RunRequest[] =>
  requests.map((request) =>
    held.has(keyOf(request)) ? { ...request, post: 'hold' as const } : request,
  )
