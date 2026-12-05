import type { VerdictGrade } from './expected-verdict.mts'
import type { RunRow } from './results-record.mts'
import { experimentReason, recordRuns, type RecordDeps } from './results-write.mts'
import type { VerifierCaseScore } from './verifier-score.mts'

/** One graded case, as `bench-verifier` scores it, kept for the record. */
export type VerifierRow = {
  score: VerifierCaseScore
  verdict: VerdictGrade | undefined
  harness: string | undefined
}

/** Expected problems the output raises, or 1 of 1 for a case with none and no output finding. */
export function verifierCounts(row: VerifierRow): Omit<RunRow, 'caseId'> {
  const { score, verdict } = row
  return {
    attempts: 1,
    passed: score.expected > 0 ? score.raisedOut : score.after === 0 ? 1 : 0,
    total: score.expected > 0 ? score.expected : 1,
    ...(verdict === undefined ? {} : { verdict: { passed: verdict.passed ? 1 : 0, total: 1 } }),
  }
}

type VerifierRecordOptions = {
  out: string
  model: string
  judge: string
  noRules: boolean
  harness?: string
}

/**
 * Merges what `bench-verifier` measured into the record at `path`. A run on another harness or
 * model is an experiment and is skipped.
 */
export async function recordVerifierRun(
  path: string,
  rows: readonly VerifierRow[],
  options: VerifierRecordOptions,
  deps: RecordDeps,
): Promise<void> {
  const reason = experimentReason(
    {
      harness: options.harness ?? rows.find((row) => row.harness !== undefined)?.harness,
    },
    options.model,
  )
  if (reason !== undefined) {
    deps.log(`record: skipped verifier, an experiment (${reason}) that is not comparable`)
    return
  }
  await recordRuns(
    path,
    [
      {
        step: 'verifier',
        arm: options.noRules ? 'no-rules' : 'with-skills',
        out: options.out,
        model: options.model,
        judge: options.judge,
        rows: rows.map((row) => ({ caseId: row.score.id, ...verifierCounts(row) })),
      },
    ],
    deps,
  )
}
