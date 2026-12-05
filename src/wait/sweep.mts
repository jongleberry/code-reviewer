import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'
import { asRecord } from '../tracker/json.mts'

/** Once a failed or unfinished sweep has been tried, the next try waits this long. */
export const SWEEP_RETRY_MS = 60 * 60 * 1000

/** After the poll ends, `wait` holds its line this long for a sweep still running; then it goes on without it. */
export const SWEEP_GRACE_MS = 5 * 60 * 1000

/** What `wait` injects for the daily outcomes sweep: `outcomes --owner` for one owner, then `outcomes digest`. */
export type Sweep = {
  owner(owner: string): Promise<void>
  digest(): void
}

/** The sweep record of one owner: the UTC day of the last success and the time of the last attempt. */
export type SweepRecord = { day: string | null; attemptAt: string | null }

/** `outcomes-sweep-<owner>.json` in the state directory; one file per owner, so concurrent waits never share one. */
export const sweepFile = (dir: string, owner: string) => join(dir, `outcomes-sweep-${owner}.json`)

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

/**
 * Starts the sweep for every owner whose last success is before the current UTC day and that has not
 * been tried within `SWEEP_RETRY_MS`. The attempt is recorded first, so a second `wait`, or the next
 * poll after a failure, finds it and skips: one sweep at a time per owner, one try an hour. Never
 * rejects: a failure is pushed to `problems`. Resolves when the sweep is over; undefined when none is due.
 */
export function startSweep(
  owners: readonly string[],
  deps: ReviewDeps,
  sweep: Sweep,
  problems: string[],
): Promise<void> | undefined {
  const store = deps.tracker()
  const now = store.now()
  const today = now.toISOString().slice(0, 10)
  const due = owners.filter((owner) => {
    const record = readSweepRecord(store.read(sweepFile(store.dir, owner)))
    if (record.day !== null && record.day >= today) return false
    const attempt = record.attemptAt === null ? Number.NaN : Date.parse(record.attemptAt)
    return !(now.getTime() - attempt < SWEEP_RETRY_MS)
  })
  if (due.length === 0) return undefined
  const previous = new Map(
    due.map((owner) => [owner, readSweepRecord(store.read(sweepFile(store.dir, owner))).day]),
  )
  const save = (owner: string, day: string | null) =>
    store.write(
      sweepFile(store.dir, owner),
      `${JSON.stringify({ day, attemptAt: now.toISOString() })}\n`,
    )
  return (async () => {
    const swept: string[] = []
    for (const owner of due) {
      try {
        save(owner, previous.get(owner) ?? null)
        await sweep.owner(owner)
        swept.push(owner)
      } catch (error) {
        problems.push(`outcomes sweep for ${owner} failed: ${(error as Error).message}`)
      }
    }
    if (swept.length === 0) return
    try {
      sweep.digest()
    } catch (error) {
      problems.push(`outcomes digest failed: ${(error as Error).message}`)
      return
    }
    try {
      for (const owner of swept) save(owner, today)
    } catch (error) {
      problems.push(`outcomes sweep record not saved: ${(error as Error).message}`)
    }
  })()
}

/** Waits for a started sweep up to `graceMs`; a sweep still running then is reported and left behind. */
export async function settleSweep(
  running: Promise<void> | undefined,
  graceMs: number,
  problems: string[],
): Promise<void> {
  if (running === undefined) return
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), graceMs)
  })
  const state = await Promise.race([running.then(() => 'done' as const), late])
  clearTimeout(timer)
  if (state === 'late') {
    problems.push(
      `outcomes sweep still running after ${Math.round(graceMs / 1000)}s; it is retried in an hour`,
    )
  }
}
