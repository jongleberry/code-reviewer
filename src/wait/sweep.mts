import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'
import { asRecord } from '../tracker/json.mts'

/** After a sweep was tried for an owner, the next try waits this long (a failure is not retried on every poll). */
export const SWEEP_RETRY_MS = 60 * 60 * 1000

/** The whole sweep, every owner, is aborted after this long: the `outcomes` child is killed (a `gh` or `git` call it had in flight may still finish by itself). */
export const SWEEP_TIMEOUT_MS = 10 * 60 * 1000

/** What `wait` injects for the daily outcomes sweep. */
export type Sweep = {
  /** `outcomes --owner` for one owner, as a child process that `signal` kills. */
  owner(owner: string, signal: AbortSignal): Promise<void>
  /** `outcomes digest`: local, no network. */
  digest(): void
}

/** `outcomes-sweep-<owner>.json`: the UTC day of the owner's last success and the time of its last attempt. */
export type SweepRecord = { day: string | null; attemptAt: string | null }

export const sweepFile = (dir: string, owner: string) => join(dir, `outcomes-sweep-${owner}.json`)

/**
 * One file for the whole state directory: when the sweep that is running began, null when none is.
 * Every owner's sweep writes the same two shared files (`outcomes.jsonl`, `misses.jsonl`), so waits
 * for different owners must not sweep at the same time.
 */
export const runningFile = (dir: string) => join(dir, 'outcomes-sweep.running')

export function readSweepRecord(text: string | undefined): SweepRecord {
  try {
    const record = asRecord(JSON.parse(text ?? ''))
    return {
      day: typeof record.day === 'string' ? record.day : null,
      attemptAt: typeof record.attemptAt === 'string' ? record.attemptAt : null,
    }
  } catch {
    return { day: null, attemptAt: null }
  }
}

/** Whether a sweep started under `startedAt` can still be running: it is killed at `SWEEP_TIMEOUT_MS`. */
function isRunning(text: string | undefined, now: number): boolean {
  try {
    const startedAt = asRecord(JSON.parse(text ?? '')).startedAt
    return typeof startedAt === 'string' && now - Date.parse(startedAt) < SWEEP_TIMEOUT_MS * 2
  } catch {
    return false
  }
}

/**
 * Runs the sweep to its end, before the poll reads anything, for every owner whose last success is
 * before the current UTC day and that has not been tried within `SWEEP_RETRY_MS`. It is bounded by
 * `timeoutMs`, which kills the `outcomes` child process. It records the owner's attempt first, so a failure is
 * not retried until an hour has passed, and holds `runningFile` so only one sweep runs per machine.
 * Never rejects: a failure is pushed to `problems`.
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
  let running: string | undefined
  try {
    records = new Map(
      owners.map((owner) => [owner, readSweepRecord(store.read(sweepFile(store.dir, owner)))]),
    )
    running = store.read(runningFile(store.dir))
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
  if (due.length === 0 || isRunning(running, now.getTime())) return
  /** The time of each owner's own attempt, taken just before it: a late owner is not stamped with the start. */
  const attemptedAt = new Map<string, string>()
  const save = (owner: string, day: string | null) =>
    store.write(
      sweepFile(store.dir, owner),
      `${JSON.stringify({ day, attemptAt: attemptedAt.get(owner) })}\n`,
    )
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    store.write(runningFile(store.dir), `${JSON.stringify({ startedAt: now.toISOString() })}\n`)
  } catch (error) {
    problems.push(
      `outcomes sweep skipped: the running marker could not be written: ${(error as Error).message}`,
    )
    return
  }
  const swept: string[] = []
  try {
    for (const owner of due) {
      try {
        attemptedAt.set(owner, store.now().toISOString())
        save(owner, (records.get(owner) as SweepRecord).day)
        await sweep.owner(owner, signal)
        swept.push(owner)
      } catch (error) {
        problems.push(
          signal.aborted
            ? `outcomes sweep for ${owner} stopped after ${Math.round(timeoutMs / 1000)}s; it is retried in an hour`
            : `outcomes sweep for ${owner} failed: ${(error as Error).message}`,
        )
        if (signal.aborted) break
      }
    }
    // An owner that failed may have stored results first, and the digest is local: it is always written.
    sweep.digest()
    // The day the sweep finished: one that ran across midnight is recorded on the new day.
    const finished = store.now().toISOString().slice(0, 10)
    for (const owner of swept) save(owner, finished)
  } catch (error) {
    problems.push(`outcomes digest or sweep record failed: ${(error as Error).message}`)
  }
  try {
    store.write(runningFile(store.dir), `${JSON.stringify({ startedAt: null })}\n`)
  } catch (error) {
    problems.push(
      `outcomes sweep marker not cleared (sweeps resume once it is stale): ${(error as Error).message}`,
    )
  }
}
