import { ReviewError } from '../finding.mts'
import { isCalendarDate } from './results-date.mts'
import { child, put } from './results-keys.mts'

/** A tally of graded attempts: `passed` of `total` units over `attempts` attempts. */
export type Counts = {
  attempts: number
  passed: number
  total: number
  /** The `expectedVerdict` passes; absent when the case declares no verdict. */
  verdict?: { passed: number; total: number }
}

/** The latest result of one case, step and arm. `runs` holds each `--out` that was recorded into it. */
export type Entry = Counts & {
  date: string
  commit: string
  model: string
  judge?: string
  runs: Record<string, Counts>
}

/** `cases[caseId][step][arm]`, the shape of `benchmarks/review/results.json`. */
export type ResultsRecord = {
  version: 1
  cases: Record<string, Record<string, Record<string, Entry>>>
}

/** One case's counts from one run (one `--out`). */
export type RunRow = Counts & { caseId: string }

/** What one run measured: one step in one arm, graded by one model, with its rows. */
export type RecordedRun = {
  step: string
  arm: string
  /** The run's `--out`, as given; recording it again replaces its earlier counts. */
  out: string
  date: string
  commit: string
  model: string
  judge?: string | undefined
  rows: RunRow[]
}

export const EMPTY_RECORD: ResultsRecord = { version: 1, cases: {} }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0

function fail(file: string, key: string, problem: string): never {
  throw new ReviewError(`${file}: ${key} ${problem}`)
}

function parseCounts(value: unknown, file: string, key: string): Counts {
  if (!isObject(value)) return fail(file, key, 'must be an object')
  const { attempts, passed, total, verdict } = value
  if (!isCount(attempts) || attempts < 1)
    fail(file, `${key}.attempts`, 'must be a positive integer')
  if (!isCount(passed)) fail(file, `${key}.passed`, 'must be a non-negative integer')
  if (!isCount(total) || passed > total)
    fail(file, `${key}.total`, 'must be an integer of at least passed')
  if (verdict === undefined) return { attempts, passed, total }
  if (!isObject(verdict) || !isCount(verdict.passed) || !isCount(verdict.total))
    return fail(file, `${key}.verdict`, 'must be { passed, total } of non-negative integers')
  if (verdict.passed > verdict.total) fail(file, `${key}.verdict`, 'has more passed than total')
  return { attempts, passed, total, verdict: { passed: verdict.passed, total: verdict.total } }
}

function parseEntry(value: unknown, file: string, key: string): Entry {
  const counts = parseCounts(value, file, key)
  const { date, commit, model, judge, runs } = value as Record<string, unknown>
  if (typeof date !== 'string' || !isCalendarDate(date))
    fail(file, `${key}.date`, 'must be a UTC date, YYYY-MM-DD')
  if (typeof commit !== 'string' || !/^[0-9a-f]{7,40}$/u.test(commit))
    fail(file, `${key}.commit`, 'must be an abbreviated or full commit hash')
  if (typeof model !== 'string' || model === '') fail(file, `${key}.model`, 'must be a model name')
  if (judge !== undefined && (typeof judge !== 'string' || judge === ''))
    fail(file, `${key}.judge`, 'must be a model name when given')
  if (!isObject(runs) || Object.keys(runs).length === 0)
    return fail(file, `${key}.runs`, 'must name at least one run')
  const parsed = Object.fromEntries(
    Object.entries(runs).map(([out, run]) => [out, parseCounts(run, file, `${key}.runs.${out}`)]),
  )
  const sum = totals(Object.values(parsed))
  if (
    sum.attempts !== counts.attempts ||
    sum.passed !== counts.passed ||
    sum.total !== counts.total ||
    sum.verdict?.passed !== counts.verdict?.passed ||
    sum.verdict?.total !== counts.verdict?.total
  )
    fail(file, `${key}`, 'has counts that differ from the sum of its runs')
  return { ...counts, date, commit, model, ...(judge === undefined ? {} : { judge }), runs: parsed }
}

/** Parses `results.json`. A problem names the file and the key, and stops the command. */
export function parseResults(text: string, file: string): ResultsRecord {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new ReviewError(`${file}: not valid JSON (${(error as Error).message})`, { cause: error })
  }
  if (!isObject(value) || value.version !== 1) return fail(file, 'version', 'must be 1')
  if (!isObject(value.cases)) return fail(file, 'cases', 'must be an object keyed by case id')
  const cases: ResultsRecord['cases'] = {}
  for (const [id, steps] of Object.entries(value.cases)) {
    if (!isObject(steps)) return fail(file, `cases.${id}`, 'must be an object keyed by step')
    const entriesOf = put(cases, id, {})
    for (const [step, arms] of Object.entries(steps)) {
      if (!isObject(arms))
        return fail(file, `cases.${id}.${step}`, 'must be an object keyed by arm')
      const entries: Record<string, Entry> = {}
      for (const [arm, entry] of Object.entries(arms))
        put(entries, arm, parseEntry(entry, file, `cases.${id}.${step}.${arm}`))
      put(entriesOf, step, entries)
    }
  }
  return { version: 1, cases }
}

/** Sums tallies; the verdict counts are kept only when some run has them. */
export function totals(parts: readonly Counts[]): Counts {
  const verdicts = parts.flatMap((part) => part.verdict ?? [])
  return {
    attempts: parts.reduce((sum, part) => sum + part.attempts, 0),
    passed: parts.reduce((sum, part) => sum + part.passed, 0),
    total: parts.reduce((sum, part) => sum + part.total, 0),
    ...(verdicts.length === 0
      ? {}
      : {
          verdict: {
            passed: verdicts.reduce((sum, part) => sum + part.passed, 0),
            total: verdicts.reduce((sum, part) => sum + part.total, 0),
          },
        }),
  }
}

/**
 * Merges runs into a copy of the record, replacing only the case, step and arm entries they
 * measured. A run with the same date, commit, model and judge as the entry it meets adds its
 * counts to that entry under its `out`, so three one-attempt directories make "3 of 3"; recording
 * an `out` again replaces its counts instead of adding them twice. A run dated before the entry (a
 * saved run recorded late) leaves it, and its key is added to `kept`. Any other run replaces it.
 */
export function mergeRuns(
  record: ResultsRecord,
  runs: readonly RecordedRun[],
  kept: string[] = [],
): ResultsRecord {
  const next = structuredClone(record)
  for (const run of runs) {
    for (const { caseId, ...counts } of run.rows) {
      const arms = child(child(next.cases, caseId), run.step)
      const old = Object.hasOwn(arms, run.arm) ? arms[run.arm] : undefined
      if (old !== undefined && run.date < old.date) {
        kept.push(`${caseId} ${run.step} ${run.arm} (${old.date})`)
        continue
      }
      const same =
        old !== undefined &&
        old.date === run.date &&
        old.commit === run.commit &&
        old.model === run.model &&
        old.judge === run.judge
      const parts = { ...(same ? old.runs : {}), [run.out]: counts }
      put(arms, run.arm, {
        ...totals(Object.values(parts)),
        date: run.date,
        commit: run.commit,
        model: run.model,
        ...(run.judge === undefined ? {} : { judge: run.judge }),
        runs: parts,
      })
    }
  }
  return next
}

function sorted(value: unknown): unknown {
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .toSorted()
      .map((key) => [key, sorted(value[key])]),
  )
}

/** The file text: keys sorted at every level, two-space indent, a trailing newline. */
export function serializeResults(record: ResultsRecord): string {
  return `${JSON.stringify(sorted(record), null, 2)}\n`
}
