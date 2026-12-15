import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'
import { SWEEP_TIMEOUT_MS, acquireLock, runningFile } from '../outcomes/lock.mts'
import { asRecord } from '../tracker/json.mts'

/** After a sweep was tried for an owner, the next try waits this long (a failure is not retried on every poll). */
export const SWEEP_RETRY_MS = 60 * 60 * 1000

/** What `wait` injects for the daily outcomes sweep. */
export type Sweep = {
  /**
   * `outcomes --owner` for one owner, as a child process that `signal` kills; `token` is the running
   * marker's, which lets the child skip taking it. `behind` counts pull
   * requests still due today; `failure` says why the run failed though it ended (pull requests it could
   * not read), and `warnings` are the run's other problems, reported either way.
   */
  owner(
    owner: string,
    signal: AbortSignal,
    token: string,
  ): Promise<{ behind: number; failure?: string; warnings?: readonly string[] }>
  /** `outcomes digest`: local, no network. */
  digest(): Promise<void>
}

/**
 * `outcomes-sweep-<owner>.json`: the UTC day of the owner's last success, the time of its last attempt, and
 * `failedSince`, the UTC day of the first attempt since the last success (absent after a success).
 */
export type SweepRecord = {
  day: string | null
  attemptAt: string | null
  /** Last known count for a partial attempt only. */
  behind?: number
  failedSince: string | null
}

export const sweepFile = (dir: string, owner: string) => join(dir, `outcomes-sweep-${owner}.json`)

export function readSweepRecord(text: string | undefined): SweepRecord {
  try {
    const record = asRecord(JSON.parse(text ?? ''))
    return {
      ...(typeof record.behind === 'number' &&
      Number.isSafeInteger(record.behind) &&
      record.behind > 0
        ? { behind: record.behind }
        : {}),
      day: typeof record.day === 'string' ? record.day : null,
      attemptAt: typeof record.attemptAt === 'string' ? record.attemptAt : null,
      failedSince: typeof record.failedSince === 'string' ? record.failedSince : null,
    }
  } catch {
    return { day: null, attemptAt: null, failedSince: null }
  }
}

/** The most warnings of one owner's sweep shown; the rest are counted. */
const MAX_SWEEP_WARNINGS = 3

/** One owner's sweep warnings as problem lines: the first few, then a count of the rest. */
function warningLines(owner: string, warnings: readonly string[]): string[] {
  const shown = warnings
    .slice(0, MAX_SWEEP_WARNINGS)
    .map((w) => `outcomes sweep for ${owner}: ${w}`)
  const rest = warnings.length - shown.length
  return rest > 0 ? [...shown, `outcomes sweep for ${owner}: ${rest} more warnings`] : shown
}

/**
 * Sweep due owners before polling. All batches share one lock and deadline. Record each attempt
 * up front for hourly backoff, then commit successes and partial counts only after the digest.
 * A busy lock skips the sweep. Report failures through problems so polling can continue.
 */
export async function runSweep(
  owners: readonly string[],
  deps: ReviewDeps,
  sweep: Sweep,
  problems: string[],
  timeoutMs: number = SWEEP_TIMEOUT_MS,
): Promise<void> {
  const store = deps.tracker()
  const now = store.now()
  const today = now.toISOString().slice(0, 10)
  let records: Map<string, SweepRecord>
  try {
    records = new Map(
      owners.map((owner) => [owner, readSweepRecord(store.read(sweepFile(store.dir, owner)))]),
    )
  } catch (error) {
    problems.push(
      `outcomes sweep skipped: a sweep state file could not be read: ${(error as Error).message}`,
    )
    return
  }
  const attempted = (owner: string) =>
    Date.parse((records.get(owner) as SweepRecord).attemptAt ?? '') || Number.NEGATIVE_INFINITY
  // Oldest attempt first, never-attempted before all, then by name: an owner that uses the whole
  // deadline gets its attempt stamped and goes last, so the owners after it are reached next time.
  const due = owners
    .filter((owner) => {
      const { day } = records.get(owner) as SweepRecord
      if (day !== null && day >= today) return false
      return !(now.getTime() - attempted(owner) < SWEEP_RETRY_MS)
    })
    .sort((a, b) => attempted(a) - attempted(b) || a.localeCompare(b))
  if (due.length === 0) return
  /** The time of each owner's own attempt, taken just before it: a late owner is not stamped with the start. */
  const attemptedAt = new Map<string, string>()
  const save = (owner: string, day: string | null, failedSince?: string, behind?: number) =>
    store.write(
      sweepFile(store.dir, owner),
      `${JSON.stringify({ day, attemptAt: attemptedAt.get(owner), failedSince, behind })}\n`,
    )
  const signal = AbortSignal.timeout(timeoutMs)
  let lock: ReturnType<typeof acquireLock>
  try {
    lock = acquireLock(runningFile(store.dir), now)
  } catch (error) {
    problems.push(
      `outcomes sweep skipped: the running marker could not be taken: ${(error as Error).message}`,
    )
    return
  }
  // Another sweep or a manual `outcomes` run holds the marker: it runs again at a later poll.
  if (lock.token === undefined) return
  const { token } = lock
  const swept: string[] = []
  /** Remaining PRs at the last completed batch for each partial attempt. */
  const partial = new Map<string, number>()
  try {
    for (const owner of due) {
      if (signal.aborted) break
      let behind: number | undefined
      const warnings: string[] = []
      try {
        const attemptTime = store.now().toISOString()
        attemptedAt.set(owner, attemptTime)
        const { day, failedSince } = records.get(owner) as SweepRecord
        save(owner, day, failedSince ?? attemptTime.slice(0, 10))
        // Each child persists its reads. Stop if the backlog stalls, even before the shared deadline.
        while (true) {
          const batch = await sweep.owner(owner, signal, token)
          warnings.push(...(batch.warnings ?? []))
          if (batch.failure !== undefined) {
            problems.push(`outcomes sweep for ${owner} failed: ${batch.failure}`)
            break
          }
          if (batch.behind === 0) {
            swept.push(owner)
            break
          }
          if (signal.aborted || (behind !== undefined && batch.behind >= behind)) {
            partial.set(owner, batch.behind)
            break
          }
          behind = batch.behind
        }
      } catch (error) {
        // A killed continuation leaves the last finished batch's count as the latest known backlog.
        if (signal.aborted && behind !== undefined) {
          partial.set(owner, behind)
          break
        }
        problems.push(
          signal.aborted
            ? `outcomes sweep for ${owner} stopped after ${Math.round(timeoutMs / 1000)}s; it is retried in an hour`
            : `outcomes sweep for ${owner} failed: ${(error as Error).message}`,
        )
        if (signal.aborted) break
      } finally {
        problems.push(...warningLines(owner, warnings))
      }
    }
    // An owner that failed may have stored results first, and the digest is local: it is always written.
    await sweep.digest()
    // The day the sweep finished: one that ran across midnight is recorded on the new day.
    const finished = store.now().toISOString().slice(0, 10)
    for (const owner of swept) save(owner, finished)
    // The rest of the backlog is read an hour later; the attempt counts as no failure.
    for (const [owner, behind] of partial) {
      const { day, failedSince } = records.get(owner) as SweepRecord
      save(owner, day, failedSince ?? undefined, behind)
    }
  } catch (error) {
    problems.push(`outcomes digest or sweep record failed: ${(error as Error).message}`)
  }
  try {
    lock.release()
  } catch (error) {
    problems.push(
      `outcomes sweep marker not cleared (sweeps resume once it is stale): ${(error as Error).message}`,
    )
  }
}
