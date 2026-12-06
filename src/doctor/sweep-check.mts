import { join } from 'node:path'

import { readSweepRecord } from '../wait/sweep.mts'
import type { Check, Context } from './types.mts'

const SWEEP_FILE = /^outcomes-sweep-.+\.json$/u
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Whether the last attempt failed: `wait` records the attempt before it runs and the day only on success,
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
 * The date of each owner's last daily outcomes sweep (`wait` runs it), a warning when it is older than a
 * UTC day. A machine where `wait` has not run has no record, so no check.
 */
export function sweepChecks({ io }: Context): Check[] {
  const today = io.now().toISOString().slice(0, 10)
  return (io.fs.list(io.stateDir) ?? [])
    .filter((name) => SWEEP_FILE.test(name))
    .sort()
    .map((file) => {
      const owner = file.slice('outcomes-sweep-'.length, -'.json'.length)
      const name = `outcomes-sweep:${owner}`
      const { day, attemptAt, failedSince } = readSweepRecord(
        io.fs.readText(join(io.stateDir, file)),
      )
      if (day !== null && day >= today) return { name, status: 'ok', detail: `last sweep ${day}` }
      const lead = day === null ? 'no sweep has succeeded' : `last sweep ${day}, before today (UTC)`
      return {
        name,
        status: 'warn',
        detail: `${lead}; ${attemptNote(day, attemptAt)}${failedSince === null ? '' : `, failing since ${failedSince}`}`,
        fix: `run code-reviewer wait --owner ${owner} (it retries hourly); see its problems`,
      }
    })
}
