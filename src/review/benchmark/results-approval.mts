import { gradeKey } from './approval-key.mts'
import type { Attempt } from './approval-score.mts'
import type { ExpectedFinding } from './cases.mts'
import type { Measured, StepRow } from './results-write.mts'

type Finished = Extract<Attempt, { check: unknown }>

/** The attempts that finished and were judged for the case's current claims, findings and judge; the others are not counted. */
function judged(
  attempts: ReadonlyArray<Attempt | null>,
  claims: { unwanted: ExpectedFinding[]; expected: ExpectedFinding[] },
): Finished[] {
  return attempts.flatMap((attempt) =>
    attempt !== null &&
    'check' in attempt &&
    attempt.check.outcome !== 'failed' &&
    attempt.graded !== undefined &&
    attempt.graded.inputs === gradeKey(claims, attempt.check.findings, attempt.graded.judge)
      ? [attempt]
      : [],
  )
}

/**
 * One case's counts over its judged attempts, from what each saved attempt records of its run:
 * `approval-check` counts the attempts that added no unwanted finding (a case that lists unwanted
 * claims), `approval-check-found` the attempts that added every expected finding (a case that
 * expects one). An attempt that failed or was not judged is left out of both, and a case whose
 * attempts mix models, arms or judges is left out.
 */
export function approvalMeasured(
  caseId: string,
  claims: { unwanted: ExpectedFinding[]; expected: ExpectedFinding[] },
  attempts: ReadonlyArray<Attempt | null>,
  log: (line: string) => void,
): StepRow[] {
  const done = judged(attempts, claims)
  const [first] = done
  if (first === undefined) return []
  const same = (pick: (attempt: Finished) => unknown) =>
    done.every((attempt) => pick(attempt) === pick(first))
  if (!same((a) => a.model) || !same((a) => a.noRules) || !same((a) => a.graded?.judge)) {
    log(`record: skipped ${caseId}, its saved attempts mix models, arms or judges`)
    return []
  }
  const row = (passed: number): Measured => ({
    caseId,
    model: first.model,
    arm: first.noRules === undefined ? undefined : first.noRules ? 'no-rules' : 'with-skills',
    judge: first.graded?.judge,
    counts: { attempts: done.length, passed, total: done.length },
  })
  return [
    ...(claims.unwanted.length === 0
      ? []
      : [
          {
            step: 'approval-check',
            row: row(done.filter((attempt) => !attempt.graded?.raised.some(Boolean)).length),
          },
        ]),
    ...(claims.expected.length === 0
      ? []
      : [
          {
            step: 'approval-check-found',
            row: row(done.filter((attempt) => attempt.graded?.found?.every(Boolean)).length),
          },
        ]),
  ]
}
