import type { VerdictGrade } from './expected-verdict.mts'
import type { RunRow } from './results-record.mts'
import { experimentReason, recordRuns, type RecordDeps } from './results-write.mts'
import type { VerifierCaseScore } from './verifier-score.mts'

/** One graded case, as `bench-verifier` scores it, kept for the record. */
export type VerifierRow = {
  score: VerifierCaseScore
  verdict: VerdictGrade | undefined
  harness: string | undefined
  /** What the saved result records of its run; absent in a result saved before they were recorded. */
  model: string | undefined
  noRules: boolean | undefined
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

/**
 * Merges what `bench-verifier` measured into the record at `path`. Model, arm and harness come from
 * the saved results, never from the current flags. A live run passes `ran`, the cases it verified
 * or resumed, so a case it skipped keeps no stale row; `--score-only` has no `ran` and records what
 * the directory holds. Results that do not record their model or arm, mix them, or ran as an
 * experiment (another harness or model) are not recorded.
 */
export async function recordVerifierRun(
  path: string,
  graded: readonly VerifierRow[],
  options: { out: string; judge: string },
  deps: RecordDeps,
  ran?: readonly string[],
): Promise<void> {
  const rows = ran === undefined ? graded : graded.filter((row) => ran.includes(row.score.id))
  if (ran === undefined) deps.log(`record: ${rows.length} saved result(s) in ${options.out}`)
  else if (rows.length < graded.length)
    deps.log(
      `record: ${graded.length - rows.length} saved result(s) this run did not verify skipped`,
    )
  if (rows.length === 0) {
    deps.log(`record: nothing measured, ${path} unchanged`)
    return
  }
  const models = new Set(rows.map((row) => row.model))
  const arms = new Set(rows.map((row) => row.noRules))
  const missing = [
    ...(models.has(undefined) ? ['model'] : []),
    ...(arms.has(undefined) ? ['noRules'] : []),
  ]
  if (missing.length > 0 || models.size > 1 || arms.size > 1) {
    deps.log(
      missing.length > 0
        ? `record: skipped verifier, the saved results do not record ${missing.join(' and ')}`
        : 'record: skipped verifier, the saved results mix models or arms',
    )
    return
  }
  const model = [...models][0] as string
  const reason = experimentReason(
    { harness: rows.find((row) => row.harness !== undefined)?.harness },
    model,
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
        arm: [...arms][0] === true ? 'no-rules' : 'with-skills',
        out: options.out,
        model,
        judge: options.judge,
        rows: rows.map((row) => ({ caseId: row.score.id, ...verifierCounts(row) })),
      },
    ],
    deps,
  )
}
