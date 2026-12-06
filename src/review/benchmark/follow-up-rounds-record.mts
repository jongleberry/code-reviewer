import type { RoundsGrade } from './follow-up-rounds-grade.mts'
import type { PendingRun } from './results-write.mts'

/** The part of a graded verifier row that records which follow-up rounds arm it ran in. */
type RoundsRow = {
  followUpRounds?: number | undefined
  roundsGrade?: RoundsGrade | undefined
  score: { id: string }
}

/**
 * The arm a verifier run records under. An arm that was offered follow-up rounds is its own,
 * `<arm>-follow-up-rounds:N`, so it never replaces the ordinary row of the same case; the control
 * (no rounds) keeps the ordinary arm. Undefined when the results mix rounds.
 */
export function verifierArm(arm: string, rows: readonly RoundsRow[]): string | undefined {
  const offered = new Set(rows.map((row) => row.followUpRounds ?? 0))
  if (offered.size > 1) return undefined
  const rounds = Math.max(0, ...offered)
  return rounds === 0 ? arm : `${arm}-follow-up-rounds:${rounds}`
}

/**
 * The follow-up rounds checks of the cases that declare one, as a run of their own under the arm
 * `<rules arm>-follow-up-rounds:N`: one attempt per case, passed when every check it declares held.
 */
export function roundsChecksRun(
  rows: readonly RoundsRow[],
  shared: Pick<PendingRun, 'out' | 'model' | 'judge'> & { rulesArm: string },
): PendingRun[] {
  const { rulesArm, ...rest } = shared
  const graded = rows.flatMap((row) =>
    row.roundsGrade === undefined ? [] : [{ id: row.score.id, grade: row.roundsGrade }],
  )
  if (graded.length === 0) return []
  return [
    {
      step: 'follow-up-rounds',
      arm: `${rulesArm}-follow-up-rounds:${(graded[0] as { grade: RoundsGrade }).grade.rounds}`,
      ...rest,
      rows: graded.map(({ id, grade }) => ({
        caseId: id,
        attempts: 1,
        passed: grade.passed ? 1 : 0,
        total: 1,
      })),
    },
  ]
}
