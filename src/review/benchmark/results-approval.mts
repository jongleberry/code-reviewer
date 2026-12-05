import type { Attempt } from './approval-score.mts'
import type { Measured, RecordDeps, StepRow } from './results-write.mts'

type Finished = Extract<Attempt, { check: unknown }>

/** The attempts that finished and were judged for the case's current claims; the others are not counted. */
function judged(
  attempts: ReadonlyArray<Attempt | null>,
  { expected: expecting, unwanted }: { unwanted: number; expected: number },
): Finished[] {
  return attempts.flatMap((attempt) =>
    attempt !== null &&
    'check' in attempt &&
    attempt.check.outcome !== 'failed' &&
    attempt.graded?.found?.length === expecting &&
    attempt.graded.raised.length === unwanted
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
  claims: { unwanted: number; expected: number },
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
    ...(claims.unwanted === 0
      ? []
      : [
          {
            step: 'approval-check',
            row: row(done.filter((attempt) => !attempt.graded?.raised.some(Boolean)).length),
          },
        ]),
    ...(claims.expected === 0
      ? []
      : [
          {
            step: 'approval-check-found',
            row: row(done.filter((attempt) => attempt.graded?.found?.every(Boolean)).length),
          },
        ]),
  ]
}

/**
 * With `--record`, a saved attempt that a run resumes has this run's inputs, which include the
 * model and the rules, so its model and arm are this run's: one saved before they were recorded
 * gets them now. The update goes through a temporary file and a rename, and a failure leaves the
 * saved attempt as it was, so it is only not recorded.
 */
export function stampResumedAttempt(
  path: string,
  saved: Finished,
  options: { model: string; noRules: boolean; record: boolean },
  deps: Pick<RecordDeps, 'writeFile' | 'rename' | 'log'>,
): void {
  if (!options.record || saved.model !== undefined) return
  const text = `${JSON.stringify({ ...saved, model: options.model, noRules: options.noRules }, null, 2)}\n`
  try {
    if (deps.rename === undefined) deps.writeFile(path, text)
    else {
      deps.writeFile(`${path}.tmp`, text)
      deps.rename(`${path}.tmp`, path)
    }
  } catch (error) {
    deps.log(`record: could not stamp ${path}, left as saved: ${(error as Error).message}`)
  }
}
