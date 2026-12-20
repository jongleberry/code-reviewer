import type { FocusCaseScore, FocusRawResult } from './focus-score.mts'
import { measuredRun, recordRuns, type Measured, type RecordDeps } from './results-write.mts'

/**
 * One case's focus counts: points graded correct of points, one attempt. A case that did not run
 * or errored has no counts. Model, arm and mode come from the saved result, which has no judge
 * because the grade is deterministic.
 */
export function focusMeasured(
  score: FocusCaseScore,
  raw: FocusRawResult | undefined,
): Measured | undefined {
  if (raw === undefined || score.notRun || score.error !== undefined) return undefined
  return {
    caseId: score.id,
    model: raw.model,
    // A result saved without `mode` predates the flag, so it cannot be told from a light run.
    arm:
      raw.noRules === undefined || raw.mode === undefined
        ? undefined
        : raw.noRules
          ? 'no-rules'
          : 'with-skills',
    flags: { 'mode light': raw.mode === 'light', 'rules-dir': raw.rulesDir },
    counts: { attempts: 1, passed: score.passed, total: score.total },
  }
}

/** Merges what `bench-focus` measured into the record at `path`; an experiment is skipped. */
export async function recordFocusRun(
  path: string,
  measured: readonly Measured[],
  cases: number,
  out: string,
  deps: RecordDeps,
): Promise<void> {
  if (measured.length < cases)
    deps.log(`record: ${cases - measured.length} case(s) not run or in error left out`)
  const run = measuredRun('focus', 'noRules and mode', measured, out, deps.log)
  await recordRuns(path, run === undefined ? [] : [run], deps)
}
