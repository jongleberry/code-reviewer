import type { RoundsGrade } from './follow-up-rounds-grade.mts'
import { roundsChecksRun, verifierArm } from './follow-up-rounds-record.mts'
import type { SummaryGrade } from './expected-summary.mts'
import type { VerdictGrade } from './expected-verdict.mts'
import type { RunRow } from './results-record.mts'
import { join } from 'node:path'

import type { VerifierRaw } from './verifier-grade.mts'
import { experimentReason, recordRuns, singleRun, type RecordDeps } from './results-write.mts'
import type { VerifierCaseScore } from './verifier-score.mts'

/** One graded case, as `bench-verifier` scores it, kept for the record. */
export type VerifierRow = {
  score: VerifierCaseScore
  verdict: VerdictGrade | undefined
  harness: string | undefined
  /** What the saved result records of its run; absent in a result saved before they were recorded. */
  model: string | undefined
  noRules: boolean | undefined
  /** The judge's grade of a case's `expectedSummary`; absent for a case that declares none. */
  summary?: SummaryGrade | undefined
  /** The follow-up rounds check of a case that declares one. */
  roundsGrade?: RoundsGrade | undefined
  /** The follow-up rounds the saved result was offered; absent when it had none. */
  followUpRounds?: number | undefined
}

/**
 * Expected problems the output raises, or 1 of 1 for a case with none and no output finding. A
 * case's verdict, summary claims and flag grade are counted apart: a flag-only case keeps its planted finding,
 * so its finding count says nothing of whether it passed.
 */
export function verifierCounts(row: VerifierRow): Omit<RunRow, 'caseId'> {
  const { score, verdict, summary } = row
  const { flags, impact, suggestion, forbiddenFix, requiredFix, earlier, findingChecks } = score
  const one = (grade: { passed: boolean }) => ({ passed: grade.passed ? 1 : 0, total: 1 })
  return {
    attempts: 1,
    passed: score.expected > 0 ? score.raisedOut : score.after === 0 ? 1 : 0,
    total: score.expected > 0 ? score.expected : 1,
    ...(verdict === undefined ? {} : { verdict: { passed: verdict.passed ? 1 : 0, total: 1 } }),
    ...(summary === undefined ? {} : { summary: { passed: summary.passed ? 1 : 0, total: 1 } }),
    ...(flags === undefined ? {} : { flags: one(flags) }),
    ...(impact === undefined ? {} : { impact: one(impact) }),
    ...(earlier === undefined || earlier.length === 0
      ? {}
      : {
          threads: {
            passed: earlier.filter((thread) => thread.passed).length,
            total: earlier.length,
          },
        }),
    ...(suggestion === undefined ? {} : { suggestion: one(suggestion) }),
    ...(forbiddenFix === undefined ? {} : { forbiddenFix: one(forbiddenFix) }),
    ...(requiredFix === undefined ? {} : { requiredFix: one(requiredFix) }),
    ...(findingChecks === undefined ? {} : { findingChecks: one(findingChecks) }),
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
  const run = singleRun(
    'verifier',
    'noRules',
    new Set(rows.map((row) => row.model)),
    new Set(rows.map((row) => (row.noRules === undefined ? undefined : armOf(row.noRules)))),
  )
  if (typeof run === 'string') {
    deps.log(run)
    return
  }
  const { model } = run
  const arm = verifierArm(run.arm, rows)
  if (arm === undefined) {
    deps.log('record: skipped verifier, the saved results mix follow-up rounds')
    return
  }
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
        arm,
        out: options.out,
        model,
        judge: options.judge,
        rows: rows.map((row) => ({ caseId: row.score.id, ...verifierCounts(row) })),
      },
      ...roundsChecksRun(rows, {
        out: options.out,
        model,
        judge: options.judge,
        rulesArm: run.arm,
      }),
    ],
    deps,
  )
}

const armOf = (noRules: boolean): string => (noRules ? 'no-rules' : 'with-skills')

/**
 * With `--record`, a saved output that a run resumes has this run's inputs, so its model and arm
 * are this run's: one saved before they were recorded gets them now, so the case can be recorded
 * without a new call. The update goes through a temporary file and a rename, and a failure leaves
 * the saved output as it was, so the case is only not recorded.
 */
export function stampResumed(
  id: string,
  saved: Extract<VerifierRaw, { output: unknown }>,
  options: { out: string; model: string; noRules: boolean; record: boolean },
  deps: Pick<RecordDeps, 'writeFile' | 'rename' | 'log'>,
): void {
  if (!options.record || saved.model !== undefined) return
  const path = join(options.out, 'raw', `${id}.json`)
  const stamped = { ...saved, model: options.model, noRules: options.noRules }
  const text = `${JSON.stringify(stamped, null, 2)}\n`
  try {
    if (deps.rename === undefined) deps.writeFile(path, text)
    else {
      deps.writeFile(`${path}.tmp`, text)
      deps.rename(`${path}.tmp`, path)
    }
  } catch (error) {
    deps.log(`record: could not stamp ${id}, left as saved: ${(error as Error).message}`)
  }
}
