import { join } from 'node:path'

import { readSweepRecord } from '../wait/sweep.mts'
import type { Check, Context } from './types.mts'

const SWEEP_FILE = /^outcomes-sweep-.+\.json$/u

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
      const { day } = readSweepRecord(io.fs.readText(join(io.stateDir, file)))
      if (day !== null && day >= today) return { name, status: 'ok', detail: `last sweep ${day}` }
      return {
        name,
        status: 'warn',
        detail: day === null ? 'no sweep has succeeded' : `last sweep ${day}, before today (UTC)`,
        fix: `run code-reviewer wait --owner ${owner} (it retries hourly), or code-reviewer outcomes --owner ${owner} then code-reviewer outcomes digest; see its problems`,
      }
    })
}
