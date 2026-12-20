import type { QueueEntry } from '../review/index.mts'
import { RUN_EXIT, type RunLine } from '../run/output.mts'
import { isRetryable } from './classify.mts'
import { MAX_CONCURRENT, type DispatchIo, type RunRequest } from './types.mts'

export const keyOf = (pull: { repo: string; pr: number }) => `${pull.repo.toLowerCase()}#${pull.pr}`

/**
 * The requests a sweep takes from the queue: requested pull requests, and held ones this machine
 * has no review for (`run` declines a current hold, and clears one whose head moved). In-progress
 * entries belong to a live review unless this is the start-up sweep.
 */
export function sweepRequests(entries: readonly QueueEntry[], takeInProgress: boolean) {
  return entries.flatMap((entry): RunRequest[] => {
    const base = { repo: entry.repo, pr: entry.pr, headSha: entry.headSha }
    if (entry.state === 'requested') return [base]
    if (entry.state === 'held') return entry.runDir === undefined ? [base] : []
    return takeInProgress ? [{ ...base, force: true }] : []
  })
}

export type Finished = { request: RunRequest; line: RunLine; attempts: number }

/** One run, and a second when the first failed in a way a retry can fix. */
async function runWithRetry(request: RunRequest, io: DispatchIo): Promise<Finished> {
  const first = await io.run(request)
  if (!isRetryable(first)) return { request, line: first, attempts: 1 }
  return { request, line: await io.run(request), attempts: 2 }
}

/**
 * Runs the chains with at most `MAX_CONCURRENT` at once. A chain is one pull request or one stack:
 * its members run one after another, bottom-up. A configuration problem (exit 12) stops new runs.
 */
export async function runChains(chains: RunRequest[][], io: DispatchIo): Promise<Finished[]> {
  const finished: Finished[] = []
  const pending = [...chains]
  let stopped = false
  const worker = async () => {
    for (let chain = pending.shift(); chain !== undefined; chain = pending.shift()) {
      for (const request of chain) {
        if (stopped) return
        const result = await runWithRetry(request, io)
        finished.push(result)
        if (result.line.exitCode === RUN_EXIT.precondition) stopped = true
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT, chains.length) }, worker))
  return finished
}

/** Groups requests into chains: a stack's requested members bottom-up, every other pull request alone. */
export function chainsOf(
  requests: readonly RunRequest[],
  stacks: ReadonlyMap<string, NonNullable<QueueEntry['stack']>>,
): RunRequest[][] {
  const groups = new Map<string, { position: number; request: RunRequest }[]>()
  for (const request of requests) {
    const stack = stacks.get(keyOf(request))
    const group =
      stack === undefined ? keyOf(request) : `${request.repo.toLowerCase()}#stack${stack.root}`
    const members = groups.get(group) ?? []
    groups.set(group, [...members, { position: stack?.position ?? 0, request }])
  }
  return [...groups.values()].map((members) =>
    members.toSorted((a, b) => a.position - b.position).map((member) => member.request),
  )
}
