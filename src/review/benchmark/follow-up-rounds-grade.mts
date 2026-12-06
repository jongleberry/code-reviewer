import type { FollowUpAnswer, FollowUpQuestion } from '../run/follow-up-prompt.mts'
import type { RoundsCheck } from './follow-up-rounds-check.mts'
import { referencing } from './verifier-grade.mts'
import type { VerifierInput } from './verifier-input.mts'
import type { VerifierOutput } from './verifier-run.mts'

/** How one attempt did against a case's `roundsCheck`; every field is decided by code, no judge. */
export type RoundsGrade = {
  /** The follow-up rounds the verifier was offered; 0 is the control arm. */
  rounds: number
  /** The first verifier call asked at least one follow-up question. */
  asked: boolean
  /** The questions of the first call. */
  questions: FollowUpQuestion[]
  /** `asked` is what the case expects; absent when no round was offered. */
  asksOk?: boolean
  /** Each expected path, and whether the first call's questions named it. */
  paths?: Array<{ path: string; asked: boolean }>
  pathsOk?: boolean
  /** What became of the planted finding in the final output. */
  outcome: 'kept' | 'dropped'
  outcomeOk?: boolean
  passed: boolean
}

const normal = (path: string) => path.trim().replace(/^\.\//u, '')

/** True when an output finding cites the planted finding (the first input) or its copy under another pillar. */
export function plantedKept(input: VerifierInput, output: VerifierOutput): boolean {
  const copy = input.planted.find(([original]) => original === 0)?.[1]
  return referencing(output, copy === undefined ? [0] : [0, copy]).length > 0
}

/** Grades one attempt: what the first call asked, the paths it named, and the planted finding's fate. */
export function gradeRounds(
  check: RoundsCheck,
  rounds: number,
  answers: readonly FollowUpAnswer[],
  kept: boolean,
): RoundsGrade {
  const questions = answers
    .filter((answer) => answer.round === 1)
    .map(({ question, paths }) => ({ question, paths }))
  const asked = questions.length > 0
  const outcome = kept ? 'kept' : 'dropped'
  const outcomeOk = check.outcome === undefined ? undefined : check.outcome === outcome
  const offered = rounds > 0
  const named = new Set(questions.flatMap((one) => one.paths.map(normal)))
  const paths =
    offered && check.paths !== undefined
      ? check.paths.map((path) => ({ path, asked: named.has(normal(path)) }))
      : undefined
  const asksOk = offered ? asked === check.asks : undefined
  const pathsOk = paths?.every((one) => one.asked)
  return {
    rounds,
    asked,
    questions,
    ...(asksOk === undefined ? {} : { asksOk }),
    ...(paths === undefined ? {} : { paths, pathsOk: paths.every((one) => one.asked) }),
    outcome,
    ...(outcomeOk === undefined ? {} : { outcomeOk }),
    passed: [asksOk, pathsOk, outcomeOk].every((ok) => ok !== false),
  }
}

export type RoundsSummary = {
  rounds: number
  cases: number
  asksOk: number
  pathsOk: number
  pathsTotal: number
  outcomeOk: number
  outcomeTotal: number
  passed: number
}

const count = (grades: readonly RoundsGrade[], pick: (grade: RoundsGrade) => boolean | undefined) =>
  grades.filter((grade) => pick(grade) === true).length
const graded = (
  grades: readonly RoundsGrade[],
  pick: (grade: RoundsGrade) => boolean | undefined,
) => grades.filter((grade) => pick(grade) !== undefined).length

/** Totals of the graded cases; undefined when no case declares a `roundsCheck`. */
export function summarizeRounds(
  grades: ReadonlyArray<RoundsGrade | undefined>,
): RoundsSummary | undefined {
  const some = grades.filter((grade) => grade !== undefined)
  if (some.length === 0) return undefined
  return {
    rounds: (some[0] as RoundsGrade).rounds,
    cases: some.length,
    asksOk: count(some, (grade) => grade.asksOk),
    pathsOk: count(some, (grade) => grade.pathsOk),
    pathsTotal: graded(some, (grade) => grade.pathsOk),
    outcomeOk: count(some, (grade) => grade.outcomeOk),
    outcomeTotal: graded(some, (grade) => grade.outcomeOk),
    passed: count(some, (grade) => grade.passed),
  }
}

/** The report lines of the follow-up rounds checks, apart from recall. */
export function renderRounds(summary: RoundsSummary | undefined): string[] {
  if (summary === undefined) return []
  const offered = summary.rounds > 0
  return [
    offered
      ? `Follow-up rounds offered: ${summary.rounds}.`
      : 'Follow-up rounds offered: 0 (control; asking is not graded).',
    ...(offered ? [`Asked as expected: ${summary.asksOk} of ${summary.cases}.`] : []),
    ...(summary.pathsTotal > 0
      ? [`Expected paths asked: ${summary.pathsOk} of ${summary.pathsTotal}.`]
      : []),
    ...(summary.outcomeTotal > 0
      ? [`Planted finding outcome as expected: ${summary.outcomeOk} of ${summary.outcomeTotal}.`]
      : []),
    `Rounds checks passed: ${summary.passed} of ${summary.cases}.`,
  ]
}
