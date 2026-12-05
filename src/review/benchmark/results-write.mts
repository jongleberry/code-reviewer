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
export type RecordDeps = Pick<
  BenchDeps,
  'exec' | 'readFile' | 'writeFile' | 'exists' | 'rename' | 'log'
> & {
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
 * --short HEAD`. The commit is resolved first so nothing is awaited between reading the file and
 * writing it, and the write goes through a temporary file and a rename. Two commands recording
 * into one file at once can still lose an update in that short window; there is no lock.
 */
export async function recordRuns(
  path: string,
  runs: readonly PendingRun[],
  deps: RecordDeps,
): Promise<void> {
  const measured = runs.filter((run) => run.rows.length > 0)
  if (measured.length === 0) {
    deps.log(`record: nothing measured, ${path} unchanged`)
    return
  }
  const date = (deps.now?.() ?? new Date()).toISOString().slice(0, 10)
  const commit = (await deps.exec('git', ['rev-parse', '--short', 'HEAD'])).trim()
  const stamped = measured.map((run) => ({ ...run, date, commit }))
  const text = serializeResults(mergeRuns(readRecord(path, deps), stamped))
  if (deps.rename === undefined) deps.writeFile(path, text)
  else {
    const temporary = `${path}.${process.pid}.tmp`
    deps.writeFile(temporary, text)
    deps.rename(temporary, path)
  }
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

/**
 * The one model and arm a step's saved results share, or the log line saying why they cannot be
 * recorded: a result does not record one (`armField` names the field that holds the arm), or the
 * results mix models or arms.
 */
export function singleRun(
  step: string,
  armField: string,
  models: ReadonlySet<string | undefined>,
  arms: ReadonlySet<string | undefined>,
): { model: string; arm: string } | string {
  const missing = [
    ...(models.has(undefined) ? ['model'] : []),
    ...(arms.has(undefined) ? [armField] : []),
  ]
  if (missing.length > 0)
    return `record: skipped ${step}, the saved results do not record ${missing.join(' and ')}`
  if (models.size > 1 || arms.size > 1)
    return `record: skipped ${step}, the saved results mix models or arms`
  return { model: [...models][0] as string, arm: [...arms][0] as string }
}
