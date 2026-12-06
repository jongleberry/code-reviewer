import { join } from 'node:path'

import { renderApprovalSummary, tallyCase, type Attempt } from './approval-score.mts'
import type { ApprovalCheckCase } from './approval-check-case.mts'
import type { EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { hash } from './approval-key.mts'
import { approvalMeasured } from './results-approval.mts'
import type { StepRow } from './results-write.mts'

/** A case that has an `approvalCheck`: the ones this bench runs. */
export type ApprovalItem = EvalCase & { approvalCheck: ApprovalCheckCase }

type Saved = { out: string; attempts: number; model: string }

/** Where an attempt's result is saved. */
export const rawPath = (options: Pick<Saved, 'out'>, item: EvalCase, attempt: number): string =>
  join(options.out, 'raw', item.id, `${attempt}.json`)

export const positive = (value: string, name: string): number => {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`bench-approval-check: --${name} must be a positive integer.`)
  return count
}

/**
 * Whether a saved attempt is reused by this run: it ran on the same inputs. With `--record`, an
 * attempt saved before the model and arm were recorded runs again, since its inputs do not prove
 * it saw this run's context, so it is not stamped as this run's.
 */
export const isResumable = (saved: Attempt | null, inputs: string, record: boolean): boolean =>
  saved !== null &&
  'check' in saved &&
  saved.inputs === inputs &&
  (!record || saved.model !== undefined)

export const readAttempt = (path: string, deps: BenchDeps): Attempt | null =>
  deps.exists(path) ? (JSON.parse(deps.readFile(path)) as Attempt) : null

/**
 * Tallies the saved attempts, writes `summary.json` and `summary.md`, and returns the text with
 * each case's counts for `--record`.
 */
export function summarize(
  cases: readonly ApprovalItem[],
  options: Saved,
  deps: BenchDeps,
  /** With `--record`: also work out the counts, logging a case it cannot record. */
  recording = false,
  /** With `--score-only`: an attempt that did not run from the case's current starting review counts as missing. */
  scoreOnly = false,
): { text: string; rows: StepRow[] } {
  const rows: StepRow[] = []
  const all: Array<Attempt | null> = []
  const tallies = cases.map((item) => {
    const attempts = Array.from({ length: options.attempts }, (_, at) => {
      const saved = readAttempt(rawPath(options, item, at + 1), deps)
      const ranFromCurrent =
        saved === null || !('check' in saved) || saved.start === hash(item.approvalCheck)
      return !scoreOnly || ranFromCurrent ? saved : null
    })
    all.push(...attempts)
    if (recording) {
      const claims = { unwanted: item.approvalCheck.unwanted, expected: item.expected }
      rows.push(...approvalMeasured(item.id, claims, attempts, (line) => deps.log(line)))
    }
    return tallyCase(item.id, attempts, item.expected.length)
  })
  const text = renderApprovalSummary(tallies, options.model, all)
  deps.writeFile(join(options.out, 'summary.json'), `${JSON.stringify({ tallies }, null, 2)}\n`)
  deps.writeFile(join(options.out, 'summary.md'), `${text}\n`)
  return { text, rows }
}
