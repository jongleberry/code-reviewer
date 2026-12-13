import type { BenchDeps } from './cli.mts'
import {
  EMPTY_RECORD,
  mergeRuns,
  parseResults,
  serializeResults,
  type RecordedRun,
  type ResultsRecord,
  type RunRow,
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

/** When a run was made: its UTC date and the short commit it ran on. */
export type RunStamp = { date: string; commit: string }

/** Today's date and `HEAD`: the stamp of a run made now. */
export async function stampNow(deps: RecordDeps): Promise<RunStamp> {
  const date = (deps.now?.() ?? new Date()).toISOString().slice(0, 10)
  const commit = (await deps.exec('git', ['rev-parse', '--short', 'HEAD'])).trim()
  return { date, commit }
}

/**
 * Merges the runs into the record file, stamped with `stamp` (a saved run's own date and commit)
 * or, when absent, today's UTC date and `git rev-parse --short HEAD`. The commit is resolved first
 * so nothing is awaited between reading the file and writing it, and the write goes through a
 * temporary file and a rename. Two commands recording into one file at once can still lose an
 * update in that short window; there is no lock. An entry newer than the run is kept, and logged.
 */
export async function recordRuns(
  path: string,
  runs: readonly PendingRun[],
  deps: RecordDeps,
  /** When the runs were made; now, when absent. A run recorded later passes its own. */
  stamp?: RunStamp,
): Promise<void> {
  const measured = runs.filter((run) => run.rows.length > 0)
  if (measured.length === 0) {
    deps.log(`record: nothing measured, ${path} unchanged`)
    return
  }
  const { date, commit } = stamp ?? (await stampNow(deps))
  const stamped = measured.map((run) => ({ ...run, date, commit }))
  const kept: string[] = []
  const text = serializeResults(mergeRuns(readRecord(path, deps), stamped, kept))
  for (const entry of kept) deps.log(`record: kept ${entry}, recorded after this run`)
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
 * the suite keeps experiment scores in benchmarks/review/README.md.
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

/** One case's counts from one saved result, with the identity that result records of its run. */
export type Measured = {
  caseId: string
  /** The model the saved result records; undefined for a result saved before it was recorded. */
  model: string | undefined
  arm: string | undefined
  /** The judge the saved result records; undefined for a step graded with no judge. */
  judge?: string | undefined
  /** Experiment flags the saved result records; a set one makes the run an experiment. */
  flags?: Readonly<Record<string, unknown>>
  counts: Omit<RunRow, 'caseId'>
}

/**
 * One step's run for `recordRuns`, taking model, arm, judge and experiment flags from the saved
 * results. Logs and returns nothing when there are no rows, when the results do not record a
 * model or arm or mix them or their judges, or when the run is an experiment.
 */
export function measuredRun(
  step: string,
  armField: string,
  measured: readonly Measured[],
  out: string,
  log: (line: string) => void,
): PendingRun | undefined {
  if (measured.length === 0) return undefined
  const run = singleRun(
    step,
    armField,
    new Set(measured.map((row) => row.model)),
    new Set(measured.map((row) => row.arm)),
  )
  if (typeof run === 'string') {
    log(run)
    return undefined
  }
  const judges = new Set(measured.map((row) => row.judge))
  if (judges.size > 1) {
    log(`record: skipped ${step}, the saved results mix judges`)
    return undefined
  }
  const flags: Record<string, unknown> = {}
  for (const row of measured)
    for (const [name, value] of Object.entries(row.flags ?? {})) flags[name] ||= value
  const reason = experimentReason(flags, run.model)
  if (reason !== undefined) {
    log(`record: skipped ${step}, an experiment (${reason}) that is not comparable`)
    return undefined
  }
  const [judge] = judges
  return {
    step,
    arm: run.arm,
    out,
    model: run.model,
    judge,
    rows: measured.map(({ caseId, counts }) => ({ caseId, ...counts })),
  }
}

/** One case's counts under a step of the record, for a command that records several steps. */
export type StepRow = { step: string; row: Measured }

/** Merges the rows into the record at `path`, one run per step; an experiment step is skipped. */
export async function recordStepRows(
  path: string,
  rows: readonly StepRow[],
  armField: string,
  out: string,
  deps: RecordDeps,
): Promise<void> {
  const runs: PendingRun[] = []
  for (const step of new Set(rows.map((row) => row.step))) {
    const run = measuredRun(
      step,
      armField,
      rows.filter((row) => row.step === step).map((row) => row.row),
      out,
      deps.log,
    )
    if (run !== undefined) runs.push(run)
  }
  await recordRuns(path, runs, deps)
}
