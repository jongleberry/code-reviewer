import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'
import { RUN_EXIT, type RunExit } from '../run/output.mts'
import { Precondition } from '../run/preflight.mts'
import type { TrustedAuthors } from '../review/trust.mts'
import { gapMarkerPath, moveCursor } from './gap.mts'
import { emptyBatch, handleRequests, type Batch, type WaitIo } from './handle.mts'
import { handleEvents } from './handle-comments.mts'
import { CursorRejected, type Harness } from './harness.mts'
import { runSweep, type Sweep } from './sweep.mts'

export type WaitOptions = {
  owners: string[]
  /** The request labels to wake on. */
  labels: string[]
  ignoreSenders: string[]
  timeoutSeconds: number
  cursorName: string
  own: TrustedAuthors
  /** Leave the parked record of each request handed over on disk (`dispatch` drops it when a run finishes). */
  keepParked?: boolean
  /** The sweep's deadline in milliseconds; `SWEEP_TIMEOUT_MS` when unset. */
  sweepTimeoutMs?: number
}

/** What `wait` injects beyond `ReviewDeps`: the hook-harness poll and the GitHub reads. */
export type WaitRun = WaitIo & {
  harness: Harness
  /** The daily outcomes sweep; none when it is not configured, and `wait` skips it. */
  sweep?: Sweep
}

/** What `wait` prints, as one JSON line. */
export type WaitLine = Omit<Batch, 'problems'> & {
  outcome: 'work' | 'timeout' | 'gap' | 'error'
  exitCode: RunExit
  gap: boolean
  timedOut: boolean
  cursor: string | null
  error: string | null
  problems: string[]
}

/**
 * Transient errors in a row, from one owner, after which `wait` returns the outage. hook-harness
 * retries each with a backoff of 10s, 20s, 40s, 80s, so five in a row is about 2.5 minutes down:
 * long enough to ride out a rate limit or a relay restart, short enough that the loop hears of a
 * real outage in minutes. Counted per owner, so a healthy owner cannot hide a dead one.
 */
export const MAX_TRANSIENT_ERRORS = 5

const cursorPath = (deps: ReviewDeps, name: string) =>
  join(deps.tracker().dir, `wait-${name}.cursor`)

export const waitFailure = (error: unknown): { error: string; exitCode: RunExit } => ({
  error: error instanceof Error ? error.message : String(error),
  exitCode: error instanceof Precondition ? RUN_EXIT.precondition : RUN_EXIT.failed,
})

function line(batch: Batch, patch: Partial<WaitLine>): WaitLine {
  return {
    outcome: 'timeout',
    exitCode: RUN_EXIT.noop,
    gap: false,
    timedOut: false,
    cursor: null,
    error: null,
    ...batch,
    ...patch,
  }
}

/**
 * Runs the daily outcomes sweep when one is due (docs/wait.md), then polls hook-harness until something needs the session: a request label to review, a held or
 * failed `replies` run, a gap in the event history, a hook-harness outage, or the timeout. Events
 * that need nothing are dropped and the wait goes on. The cursor is kept in the state directory and
 * moves only after a batch is handled, so a crash replays it.
 *
 * On a gap the wait goes on until every owner has answered, so one sweep covers all that lost
 * history, then moves those owners to now: the sweep that follows covers everything before.
 */
export async function wait(
  options: WaitOptions,
  deps: ReviewDeps,
  run: WaitRun,
): Promise<WaitLine> {
  const batch = emptyBatch()
  const store = deps.tracker()
  const path = cursorPath(deps, options.cursorName)
  const gapPath = gapMarkerPath(store.dir, options.cursorName)
  const owners = options.owners.map((owner) => owner.toLowerCase())
  const labels = new Set(options.labels.map((label) => label.toLowerCase()))
  const context = {
    deps,
    io: run,
    labels,
    own: options.own,
    ignoreSenders: options.ignoreSenders,
    pending: new Map(),
    keepParked: options.keepParked === true,
  }
  /** The line to return; replies still waiting on an in-progress pull request are listed, not lost. */
  const finish = (patch: Partial<WaitLine>) => {
    for (const waiting of context.pending.values()) {
      batch.problems.push(
        `${waiting.pull.repo}#${waiting.pull.pr}: ${waiting.events} reply event(s) were still waiting for its in-progress label to clear`,
      )
    }
    return line(batch, patch)
  }
  // Without a saved cursor the poll starts from the time it is asked to, so it is asked from now, before the sweep.
  const startedAt = deps.tracker().now()
  // Before any event is read or cursor written: events replay from the cursor, so the delay loses nothing.
  if (run.sweep !== undefined) {
    await runSweep(options.owners, deps, run.sweep, batch.problems, options.sweepTimeoutMs)
  }
  const signal = AbortSignal.timeout(options.timeoutSeconds * 1000)
  let cursor = store.read(path)?.trim() || undefined
  const errors = new Map<string, number>()
  // Requests parked for a usage limit come back once their time has passed, whatever else happens.
  // With no saved cursor the first poll does this, so the cursor is saved before work is returned.
  if (cursor !== undefined) {
    await handleRequests([], context, batch, options.owners)
    // A gap whose sweep was never reported done: the caller stopped before it.
    if (context.keepParked && store.read(gapPath)?.trim()) {
      return finish({ outcome: 'gap', exitCode: RUN_EXIT.posted, gap: true, cursor })
    }
    if (batch.requests.length > 0) {
      return finish({ outcome: 'work', exitCode: RUN_EXIT.posted, cursor })
    }
  }
  const gapped = new Set<string>()
  const answered = new Set<string>()
  const allAnswered = () => owners.every((owner) => answered.has(owner))
  try {
    for await (const polled of run.harness({
      owners: options.owners,
      labels: options.labels,
      ignoreSenders: options.ignoreSenders,
      signal,
      after: cursor,
      ...(cursor === undefined ? { since: startedAt } : {}),
    })) {
      // A failed poll answers nothing, but once there is a gap to report it is not waited for.
      if (!('error' in polled) || gapped.size > 0) answered.add(polled.owner)
      if ('error' in polled) {
        const count = (errors.get(polled.owner) ?? 0) + 1
        errors.set(polled.owner, count)
        // With a gap to report, a failing owner is not waited for: its next poll can report its own.
        if (count >= MAX_TRANSIENT_ERRORS && gapped.size === 0) {
          return finish({
            outcome: 'error',
            exitCode: RUN_EXIT.failed,
            cursor: cursor ?? null,
            error: `hook-harness failed ${count} polls in a row for ${polled.owner}: ${polled.error.message}`,
          })
        }
      } else if (polled.gap) {
        errors.delete(polled.owner)
        // Written before the cursor can move past the lost events.
        if (context.keepParked) store.write(gapPath, `${store.now().toISOString()}\n`)
        gapped.add(polled.owner)
        cursor = polled.cursor
      } else {
        errors.delete(polled.owner)
        await handleEvents(polled.events, context, batch, options.owners)
        cursor = polled.cursor
        store.write(path, `${cursor}\n`)
        if (gapped.size === 0 && (batch.requests.length > 0 || batch.attention.length > 0)) {
          return finish({ outcome: 'work', exitCode: RUN_EXIT.posted, cursor })
        }
      }
      if (gapped.size > 0 && allAnswered()) break
    }
  } catch (error) {
    if (error instanceof CursorRejected) {
      throw new Precondition(
        `the cursor in ${path} is not one hook-harness accepts (${error.message}); delete the file to start from now.`,
        { cause: error },
      )
    }
    throw error
  }
  if (gapped.size > 0) {
    cursor = await moveCursor(cursor as string, owners, gapped, store.now())
    store.write(path, `${cursor}\n`)
    return finish({ outcome: 'gap', exitCode: RUN_EXIT.posted, gap: true, cursor })
  }
  return finish({ cursor: cursor ?? null, timedOut: true })
}
