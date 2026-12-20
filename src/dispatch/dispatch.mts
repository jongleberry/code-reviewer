import type { QueueEntry } from '../review/index.mts'
import { RUN_EXIT, runLine, type RunExit, type RunLine } from '../run/output.mts'
import { classify, type Attention, type AttentionKind } from './classify.mts'
import { chainsOf, keyOf, runChains, sweepRequests } from './chains.mts'
import type { DispatchIo, DispatchOptions, DispatchStatus, RunRequest } from './types.mts'

const message = (error: unknown) => (error as Error).message

const stampOf = (io: DispatchIo) => io.now().toISOString().replace(/[:.]/gu, '-')
const fileOf = (io: DispatchIo, label: string, pull: { repo: string; pr: number }) =>
  `${stampOf(io)}-${label}-${pull.repo.replace('/', '_')}-${pull.pr}.json`

/**
 * One round: `wait` (or a queue sweep after a gap, an outage or at start-up), then `run` for each
 * request. Every finished run goes to the outbox as one file; the status lists only what needs a
 * person, so a routine post produces nothing for the session.
 */
export async function dispatchRound(
  options: DispatchOptions,
  io: DispatchIo,
): Promise<DispatchStatus> {
  const attention: Attention[] = []
  const problems: string[] = []
  const requests = new Map<string, RunRequest>()
  const add = (found: readonly RunRequest[]) => {
    for (const request of found)
      if (!requests.has(keyOf(request))) requests.set(keyOf(request), request)
  }
  const note = (kind: AttentionKind, pull: { repo: string; pr: number } | null, reason: string) =>
    attention.push({ kind, repo: pull?.repo ?? null, pr: pull?.pr ?? null, reason, outbox: null })
  const finish = (patch: Partial<DispatchStatus> & Pick<DispatchStatus, 'source'>) => {
    const exitCode: RunExit = attention.some((item) => item.kind === 'configuration')
      ? RUN_EXIT.precondition
      : attention.length > 0
        ? RUN_EXIT.held
        : patch.ran === 0 && patch.timedOut === true
          ? RUN_EXIT.noop
          : RUN_EXIT.posted
    const outcome: DispatchStatus['outcome'] =
      exitCode === RUN_EXIT.precondition
        ? 'error'
        : exitCode === RUN_EXIT.held
          ? 'attention'
          : exitCode === RUN_EXIT.noop
            ? 'idle'
            : 'done'
    return {
      ran: 0,
      posted: 0,
      gap: false,
      timedOut: false,
      outage: false,
      ...patch,
      outcome,
      exitCode,
      attention,
      problems,
    }
  }

  let gap = false
  let outage = false
  let timedOut = false
  let sweep = options.sweep
  const source = options.sweep ? 'sweep' : 'wait'
  if (!options.sweep) {
    const waited = await io.wait()
    if (waited.exitCode === RUN_EXIT.precondition) {
      note('configuration', null, waited.error ?? 'wait failed')
      return finish({ source })
    }
    problems.push(...(waited.problems ?? []))
    for (const item of waited.attention ?? []) {
      const kind =
        item.exitCode === RUN_EXIT.held
          ? 'reply-held'
          : item.exitCode === RUN_EXIT.posted || item.exitCode === RUN_EXIT.noop
            ? 'flagged'
            : 'reply-failed'
      attention.push({
        kind,
        repo: item.repo,
        pr: item.pr,
        reason: item.reason ?? item.attention.join('; '),
        outbox: io.outbox(fileOf(io, kind, item), JSON.stringify(item)),
      })
    }
    add(waited.requests ?? [])
    gap = waited.gap === true
    timedOut = waited.timedOut === true
    outage = waited.exitCode === RUN_EXIT.failed
    sweep = gap || outage
  }
  // The queue read of a sweep also carries the stack order of every entry.
  let entries: QueueEntry[] | undefined
  if (sweep || requests.size > 1) {
    try {
      entries = await io.queue()
    } catch (error) {
      problems.push(`could not read the queue: ${message(error)}`)
      if (sweep) note('failed', null, `could not read the queue: ${message(error)}`)
    }
  }
  if (sweep && entries !== undefined) add(sweepRequests(entries, options.sweep))
  const stacks = new Map<string, NonNullable<QueueEntry['stack']>>()
  for (const entry of entries ?? [])
    if (entry.stack !== undefined) stacks.set(keyOf(entry), entry.stack)

  const finished = await runChains(chainsOf([...requests.values()], stacks), io)
  let posted = 0
  for (const { request, line, attempts } of finished) {
    const outbox = io.outbox(fileOf(io, 'run', request), JSON.stringify({ attempts, line }))
    if (line.outcome === 'posted') posted++
    const found = classify(line, attempts > 1)
    if (found !== undefined)
      attention.push({
        kind: found.kind,
        repo: request.repo,
        pr: request.pr,
        reason: found.reason,
        outbox,
      })
  }
  return finish({ source, ran: finished.length, posted, gap, outage, timedOut })
}

/** The line a child that printed no JSON becomes. */
export const failedLine = (request: RunRequest, reason: string): RunLine =>
  runLine('error', RUN_EXIT.failed, {
    repo: request.repo,
    pr: request.pr,
    headSha: request.headSha,
    reason,
    attention: [reason],
  })
