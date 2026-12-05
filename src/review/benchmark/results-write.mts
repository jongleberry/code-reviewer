import type { BenchDeps } from './cli.mts'
import {
  EMPTY_RECORD,
  mergeRuns,
  parseResults,
  serializeResults,
  type RecordedRun,
  type ResultsRecord,
} from './results-record.mts'

/** What recording needs: `exec` for the commit, and the file calls the bench already has. */
export type RecordDeps = Pick<BenchDeps, 'exec' | 'readFile' | 'writeFile' | 'exists' | 'log'> & {
  /** The clock; tests set it. */
  now?: () => Date
}

/** The model a benchmark measures on; a run on another model is an experiment and is not recorded. */
export const RECORDED_MODEL = 'sonnet'

/** Reads the record; a missing file is empty and a malformed one stops with its file and key. */
export function readRecord(
  path: string,
  deps: Pick<BenchDeps, 'exists' | 'readFile'>,
): ResultsRecord {
  return deps.exists(path) ? parseResults(deps.readFile(path), path) : EMPTY_RECORD
}

/** A run before the date and commit are known; `recordRuns` adds both. */
export type PendingRun = Omit<RecordedRun, 'date' | 'commit'>

/**
 * Merges the runs into the record file, stamped with today's UTC date and `git rev-parse
 * --short HEAD`. A run that was an experiment is not passed here: the caller skips it.
 */
export async function recordRuns(
  path: string,
  runs: readonly PendingRun[],
  deps: RecordDeps,
): Promise<void> {
  const record = readRecord(path, deps)
  const measured = runs.filter((run) => run.rows.length > 0)
  if (measured.length === 0) {
    deps.log(`record: nothing measured, ${path} unchanged`)
    return
  }
  const date = (deps.now?.() ?? new Date()).toISOString().slice(0, 10)
  const commit = (await deps.exec('git', ['rev-parse', '--short', 'HEAD'])).trim()
  const stamped = measured.map((run) => ({ ...run, date, commit }))
  deps.writeFile(path, serializeResults(mergeRuns(record, stamped)))
  deps.log(`record: ${stamped.length} run(s) merged into ${path}`)
}

/**
 * Names why a run is an experiment (a flag that is set, or a model other than the default), or
 * undefined for a normal run. An experiment is not recorded, so it cannot replace a normal row;
 * the suite keeps its numbers in HISTORY.md.
 */
export function experimentReason(
  flags: Readonly<Record<string, unknown>>,
  model: string,
): string | undefined {
  const used = Object.entries(flags)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([name]) => name)
  if (model !== RECORDED_MODEL) used.push(`model ${model}`)
  return used.length === 0 ? undefined : used.join(', ')
}
