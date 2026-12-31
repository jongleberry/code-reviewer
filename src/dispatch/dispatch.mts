import { PARK_FALLBACK_MS } from '../review/park-record.mts'
import type { QueueEntry } from '../review/index.mts'
import { RUN_EXIT, runLine, type RunExit, type RunLine } from '../run/output.mts'
import { classify, type Attention, type AttentionKind } from './classify.mts'
import { freshClaims, keyOf, sweepRequests, takeovers, withSavedHolds } from './chains.mts'
import { learnStacks, type StackOrder } from './order.mts'
import { noteOnce, pickupFrom, unorderedProblem } from './pickup.mts'
import { runPool } from './pool.mts'
import { statusOf } from './status.mts'
import type { DispatchIo, DispatchOptions, DispatchStatus, RunRequest } from './types.mts'

const message = (error: unknown) => (error as Error).message

const stampOf = (io: DispatchIo) => io.now().toISOString().replace(/[:.]/gu, '-')
const fileOf = (io: DispatchIo, label: string, pull: { repo: string; pr: number }) =>
  `${stampOf(io)}-${label}-${pull.repo.replace('/', '_')}-${pull.pr}.json`

/** Run exits that finish a request: posted, held, or nothing to do. */
const FINISHED = new Set<RunExit>([RUN_EXIT.posted, RUN_EXIT.held, RUN_EXIT.noop])

/** Rounds of `wait` failing in a row before the failure is listed for a person. */
export const WAIT_FAILURES_REPORTED = 3
/** The pause before the next `wait` doubles from here with each failed round, up to the cap. */
const BACKOFF_MS = 30_000
const BACKOFF_CAP_MS = 10 * 60_000

/**
 * One round: `wait` (or a queue sweep after a gap, an outage or on request), then `run` for each
 * request, adding the queue's new requests while a job slot is free. Each finished run goes to the outbox as its own file the moment it ends; the status
 * lists only what needs a person, so a routine post produces nothing for the session.
 */
export async function dispatchRound(
  options: DispatchOptions,
  io: DispatchIo,
): Promise<DispatchStatus> {
  const attention: Attention[] = []
  const problems: string[] = []
  const friction: DispatchStatus['friction'] = []
  const requests = new Map<string, RunRequest>()
  const add = (found: readonly RunRequest[]) => {
    for (const request of found)
      if (!requests.has(keyOf(request))) requests.set(keyOf(request), request)
  }
  const note = (
    kind: AttentionKind,
    pull: { repo: string; pr: number } | null,
    reason: string,
    outbox: string | null = null,
  ) => attention.push({ kind, repo: pull?.repo ?? null, pr: pull?.pr ?? null, reason, outbox })
  const finish = (patch: Partial<DispatchStatus> & Pick<DispatchStatus, 'source'>) =>
    statusOf(patch, attention, problems, friction)

  let gap = false
  let outage = false
  let timedOut = false
  let sweep = options.mode !== 'wait'
  const source = sweep ? 'sweep' : 'wait'
  let streak = 0
  if (!sweep) {
    streak = io.waitFailures()
    if (streak > 0) await io.sleep(Math.min(BACKOFF_MS * 2 ** (streak - 1), BACKOFF_CAP_MS))
    // A `wait` that cannot run or prints no line fails the same way as one that prints an error.
    const waited: Awaited<ReturnType<DispatchIo['wait']>> = await io
      .wait()
      .catch((error: unknown) => ({
        outcome: 'error' as const,
        exitCode: RUN_EXIT.failed,
        error: message(error),
      }))
    if (waited.exitCode === RUN_EXIT.precondition) {
      note('configuration', null, waited.error ?? 'wait failed')
      return finish({ source })
    }
    outage = waited.exitCode === RUN_EXIT.failed
    if (outage) {
      const reason = waited.error ?? 'no reason given'
      io.setWaitFailures(streak + 1)
      problems.push(`wait failed: ${reason}`)
      if (streak + 1 >= WAIT_FAILURES_REPORTED)
        note('wait-failing', null, `wait failed ${streak + 1} rounds in a row: ${reason}`)
    } else if (streak > 0 && waited.gap !== true) io.setWaitFailures(0)
    problems.push(...(waited.problems ?? []))
    for (const item of waited.attention ?? []) {
      const kind =
        item.exitCode === RUN_EXIT.held
          ? 'reply-held'
          : item.exitCode === RUN_EXIT.posted || item.exitCode === RUN_EXIT.noop
            ? 'flagged'
            : 'reply-failed'
      note(
        kind,
        item,
        [item.reason, ...item.attention].filter((part) => part).join('; '),
        io.outbox(fileOf(io, kind, item), JSON.stringify(item)),
      )
    }
    add(waited.requests ?? [])
    gap = waited.gap === true
    timedOut = waited.timedOut === true
    sweep = gap || outage
  }
  // A sweep takes the queue's requests; runs that may share the round with another need stack order.
  let entries: QueueEntry[] | undefined
  if (sweep || requests.size > 1 || (requests.size === 1 && options.jobs > 1)) {
    try {
      entries = await io.queue()
    } catch (error) {
      problems.push(`could not read the queue: ${message(error)}`)
      if (sweep) note('failed', null, `could not read the queue: ${message(error)}`)
    }
  }
  // `wait` returns an owed gap without polling, so its failed queue read backs off like a failed `wait`.
  if (gap && entries === undefined) io.setWaitFailures(streak + 1)
  else if (gap && streak > 0) io.setWaitFailures(0)
  if (sweep && entries !== undefined) {
    add(sweepRequests(entries, options.mode === 'start', io.parkedHolds(), io.now()))
    for (const { entry, line } of takeovers(entries))
      note(
        'held',
        entry,
        line.reason,
        io.outbox(fileOf(io, 'held', entry), JSON.stringify({ line })),
      )
    if (options.mode === 'start')
      for (const fresh of freshClaims(entries, io.now()))
        problems.push(
          `${fresh.repo}#${fresh.pr} is in progress with a claim from the last 30 minutes: not forced, a live review may be running; run dispatch --sweep again once it is idle`,
        )
  }
  const order: StackOrder = new Map()
  learnStacks(order, entries ?? [])
  if (requests.size > 1 || options.jobs > 1)
    for (const request of requests.values())
      if (!order.has(keyOf(request))) noteOnce(problems, unorderedProblem(request.repo))

  let ran = 0
  let posted = 0
  const skipped = await runPool(
    withSavedHolds([...requests.values()], io.parkedHolds()),
    options.jobs,
    io,
    order,
    pickupFrom(io, order, problems),
    (done) => {
      const { request, line, lines, attempts } = done
      const outbox = io.outbox(
        fileOf(io, 'run', request),
        JSON.stringify({ attempts, line, lines }),
      )
      ran++
      // `wait` leaves the parked record in place: it goes only when a run finished the request. A
      // run that stopped on a configuration problem or failed has not; its record moves an hour on,
      // or `wait` would return it first on every round and never read a new event. One parked
      // again by a usage limit wrote its own record.
      if (line.parkedUntil === null) {
        if (FINISHED.has(line.exitCode)) io.releaseParked(request)
        else io.deferParked(request, new Date(io.now().getTime() + PARK_FALLBACK_MS).toISOString())
      }
      if (line.outcome === 'posted') posted++
      if (lines.some((attempt) => attempt.friction.length > 0))
        friction.push({ repo: request.repo, pr: request.pr, outbox })
      // A retried run's first attempt may have left a claim or label behind: the retry's line hides it.
      const earlier = lines.slice(0, -1).flatMap((attempt) => attempt.problems)
      if (earlier.length > 0)
        note('problems', request, `first attempt: ${earlier.join('; ')}`, outbox)
      for (const found of classify(line, attempts > 1))
        note(found.kind, request, found.reason, outbox)
    },
  )
  for (const request of skipped)
    note(
      'skipped',
      request,
      'not started: a run hit a configuration problem. The label is still on; fix it, then run dispatch --queue',
    )
  // Last, so a round that stops early leaves the gap owed and the next one sweeps again.
  if (sweep && entries !== undefined) io.gapSwept()
  return finish({
    source,
    ran,
    posted,
    gap,
    outage,
    timedOut,
    skipped: skipped.map(({ repo, pr }) => ({ repo, pr })),
  })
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
