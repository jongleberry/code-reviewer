import { join } from 'node:path'

import { LOCK_STALE_MS, runningFile } from '../outcomes/lock.mts'
import { asRecord } from '../tracker/json.mts'
import { readSweepRecord } from '../wait/sweep.mts'
import type { Check, Context } from './types.mts'

const SWEEP_FILE = /^outcomes-sweep-.+\.json$/u
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * For attempts without a partial count or running marker, `wait` records the attempt before it runs and the day only on success,
 * so an attempt after the last successful day ended (or any attempt, when none has succeeded) failed.
 */
function attemptNote(day: string | null, attemptAt: string | null): string {
  if (attemptAt === null) return day === null ? 'never attempted' : 'not attempted since'
  const dayEnd = day === null ? Number.NEGATIVE_INFINITY : Date.parse(`${day}T00:00:00Z`) + DAY_MS
  return Date.parse(attemptAt) >= dayEnd
    ? `last attempt ${attemptAt} failed`
    : 'not attempted since'
}

/**
 * When the sweep's running marker was taken, if one is held and fresh: `wait` writes an owner's attempt
 * before it runs, so an attempt made since then is still running, not failed.
 */
function runningSince(read: (path: string) => string | undefined, dir: string, now: number) {
  try {
    const { startedAt } = asRecord(JSON.parse(read(runningFile(dir)) ?? 'null'))
    if (typeof startedAt !== 'string') return undefined
    return now - Date.parse(startedAt) < LOCK_STALE_MS ? startedAt : undefined
  } catch {
    return undefined
  }
}

/**
 * The date of each owner's last daily outcomes sweep (`wait` runs it), a warning when it is older than a
 * UTC day. A machine where `wait` has not run has no record, so no check.
 */
export function sweepChecks({ io }: Context): Check[] {
  const today = io.now().toISOString().slice(0, 10)
  const since = runningSince((path) => io.fs.readText(path), io.stateDir, io.now().getTime())
  const records = (io.fs.list(io.stateDir) ?? [])
    .filter((name) => SWEEP_FILE.test(name))
    .sort()
    .map((file) => ({
      owner: file.slice('outcomes-sweep-'.length, -'.json'.length),
      ...readSweepRecord(io.fs.readText(join(io.stateDir, file))),
    }))
  // One marker covers a sweep's owners, which run one after another, each writing its attempt as it
  // starts: only the latest attempt since the marker was taken may still be running.
  const current =
    since === undefined
      ? undefined
      : records
          .map((record) => record.attemptAt)
          .filter((at): at is string => at !== null && at >= since)
          .sort()
          .at(-1)
  return records.map(({ owner, day, attemptAt, failedSince, behind }) => {
    const name = `outcomes-sweep:${owner}`
    if (day !== null && day >= today) return { name, status: 'ok', detail: `last sweep ${day}` }
    const lead = day === null ? 'no sweep has succeeded' : `last sweep ${day}, before today (UTC)`
    // The attempt writes today's failedSince as it starts; only an earlier day is a failure yet.
    const running = current !== undefined && attemptAt === current
    const failure =
      failedSince === null
        ? ''
        : behind !== undefined
          ? `, earlier failure on ${failedSince}`
          : running && failedSince >= today
            ? ''
            : `, failing since ${failedSince}`
    const note =
      behind !== undefined
        ? `last attempt ${attemptAt} partial: ${behind} PR${behind === 1 ? '' : 's'} behind`
        : running
          ? `attempt ${attemptAt} in progress`
          : attemptNote(day, attemptAt)
    return {
      name,
      status: 'warn',
      detail: `${lead}; ${note}${failure}`,
      fix: `run code-reviewer wait --owner ${owner} (it retries hourly); see its problems`,
    }
  })
}
