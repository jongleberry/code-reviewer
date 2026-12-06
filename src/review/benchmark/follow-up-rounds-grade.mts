import { ReviewError } from '../finding.mts'
import type { FollowUpAnswer, FollowUpQuestion } from '../run/follow-up-prompt.mts'
import type { RoundsCheck, RoundsOutcome } from './follow-up-rounds-check.mts'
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
  outcome: RoundsOutcome
  outcomeOk?: boolean
  /** The fate of each planted finding the case states an outcome for, when it uses `outcomes`. */
  outcomes?: Array<{
    finding: number
    expected: RoundsOutcome
    outcome: RoundsOutcome
    ok: boolean
  }>
  outcomesOk?: boolean
  passed: boolean
}

/**
 * Stops on a `roundsCheck` that names a planted finding the case does not have: such a finding
 * would read as `dropped` and pass an expected `dropped` for something the verifier never saw.
 */
export function assertRoundsFindings(
  item: { id: string; roundsCheck?: RoundsCheck },
  planted: number,
): void {
  const { outcome, outcomes } = item.roundsCheck ?? {}
  const named = outcomes?.map((one) => one.finding) ?? (outcome === undefined ? [] : [0])
  const missing = named.find((finding) => finding >= planted)
  if (missing !== undefined)
    throw new ReviewError(
      `${item.id}: roundsCheck names planted finding ${missing}, but the planted findings file has ${planted}.`,
    )
}

const normal = (path: string) => path.trim().replace(/^\.\//u, '')

/** True when an output finding cites planted finding `finding` (an input index) or its copy under another pillar. */
export function plantedKept(input: VerifierInput, output: VerifierOutput, finding = 0): boolean {
  const copy = input.planted.find(([original]) => original === finding)?.[1]
  return referencing(output, copy === undefined ? [finding] : [finding, copy]).length > 0
}

/** Grades one attempt: what the first call asked, the paths it named, and the planted finding's fate. */
export function gradeRounds(
  check: RoundsCheck,
  rounds: number,
  answers: readonly FollowUpAnswer[],
  kept: (finding: number) => boolean,
): RoundsGrade {
  const questions = answers
    .filter((answer) => answer.round === 1)
    .map(({ question, paths }) => ({ question, paths }))
  const asked = questions.length > 0
  const fate = (finding: number): RoundsOutcome => (kept(finding) ? 'kept' : 'dropped')
  const outcome = fate(0)
  const outcomeOk = check.outcome === undefined ? undefined : check.outcome === outcome
  const outcomes = check.outcomes?.map(({ finding, outcome: expected }) => ({
    finding,
    expected,
    outcome: fate(finding),
    ok: fate(finding) === expected,
  }))
  const outcomesOk = outcomes?.every((one) => one.ok)
  const offered = rounds > 0
  const named = new Set(questions.flatMap((one) => one.paths.map(normal)))
  const paths =
    offered && check.paths !== undefined
      ? check.paths.map((path) => ({ path, asked: named.has(normal(path)) }))
      : undefined
  const asksOk = offered && check.asks !== undefined ? asked === check.asks : undefined
  const pathsOk = paths?.every((one) => one.asked)
  return {
    rounds,
    asked,
    questions,
    ...(asksOk === undefined ? {} : { asksOk }),
    ...(paths === undefined ? {} : { paths, pathsOk: paths.every((one) => one.asked) }),
    outcome,
    ...(outcomeOk === undefined ? {} : { outcomeOk }),
    ...(outcomes === undefined ? {} : { outcomes, outcomesOk: outcomes.every((one) => one.ok) }),
    passed: [asksOk, pathsOk, outcomeOk, outcomesOk].every((ok) => ok !== false),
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
  /** Planted findings handled as expected, and the findings a case states an outcome for. */
  findingsOk: number
  findingsTotal: number
  /** Cases offered rounds whose check leaves `asks` out: asking is observed, not graded. */
  probeCases: number
  probeAsked: number
  probePaths: string[]
  passed: number
}

const count = (grades: readonly RoundsGrade[], pick: (grade: RoundsGrade) => boolean | undefined) =>
  grades.filter((grade) => pick(grade) === true).length
const graded = (
  grades: readonly RoundsGrade[],
  pick: (grade: RoundsGrade) => boolean | undefined,
) => grades.filter((grade) => pick(grade) !== undefined).length

/** Totals of the graded cases, one per rounds limit; empty when no case declares a `roundsCheck`. */
export function summarizeRounds(grades: ReadonlyArray<RoundsGrade | undefined>): RoundsSummary[] {
  const some = grades.filter((grade) => grade !== undefined)
  const limits = [...new Set(some.map((grade) => grade.rounds))].toSorted((a, b) => a - b)
  return limits.map((rounds) => {
    const same = some.filter((grade) => grade.rounds === rounds)
    const probes = same.filter((grade) => rounds > 0 && grade.asksOk === undefined)
    const sum = (pick: (grade: RoundsGrade) => number) =>
      same.reduce((total, grade) => total + pick(grade), 0)
    return {
      rounds,
      cases: same.length,
      asksOk: count(same, (grade) => grade.asksOk),
      pathsOk: count(same, (grade) => grade.pathsOk),
      pathsTotal: graded(same, (grade) => grade.pathsOk),
      outcomeOk: count(same, (grade) => grade.outcomeOk),
      outcomeTotal: graded(same, (grade) => grade.outcomeOk),
      findingsOk: sum((grade) => grade.outcomes?.filter((one) => one.ok).length ?? 0),
      findingsTotal: sum((grade) => grade.outcomes?.length ?? 0),
      probeCases: probes.length,
      probeAsked: probes.filter((grade) => grade.asked).length,
      probePaths: [
        ...new Set(
          probes.flatMap((grade) => grade.questions.flatMap((one) => one.paths.map(normal))),
        ),
      ].toSorted(),
      passed: count(same, (grade) => grade.passed),
    }
  })
}

/** The saved verifier result, as far as the rounds check needs it. */
type SavedRounds = {
  input: VerifierInput
  output: VerifierOutput
  rounds?: { limit: number; answers: readonly FollowUpAnswer[] }
}

/**
 * Grades a saved result against the case's `roundsCheck` as it reads now, so an edited check is
 * never scored from the grade saved beside the old one. The saved questions and the final output
 * are what the model produced; the expectation is applied here.
 */
export function regradeRounds(
  item: { id: string; roundsCheck?: RoundsCheck },
  raw: SavedRounds,
): RoundsGrade | undefined {
  if (item.roundsCheck === undefined) return undefined
  assertRoundsFindings(item, raw.input.findings.length - raw.input.planted.length)
  const { limit = 0, answers = [] } = raw.rounds ?? {}
  return gradeRounds(item.roundsCheck, limit, answers, (finding) =>
    plantedKept(raw.input, raw.output, finding),
  )
}

/** The report lines of the follow-up rounds checks, apart from recall, for each rounds limit. */
export function renderRounds(summaries: readonly RoundsSummary[]): string[] {
  return summaries.flatMap((summary) => {
    const offered = summary.rounds > 0
    return [
      offered
        ? `Follow-up rounds offered: ${summary.rounds}.`
        : 'Follow-up rounds offered: 0 (control; asking is not graded).',
      ...(offered && summary.probeCases < summary.cases
        ? [`Asked as expected: ${summary.asksOk} of ${summary.cases - summary.probeCases}.`]
        : []),
      ...(summary.probeCases > 0
        ? [
            `Asked: ${summary.probeAsked} of ${summary.probeCases} cases (observed, not graded)${
              summary.probePaths.length > 0 ? `: ${summary.probePaths.join(', ')}` : ''
            }.`,
          ]
        : []),
      ...(summary.pathsTotal > 0
        ? [`Expected paths asked: ${summary.pathsOk} of ${summary.pathsTotal}.`]
        : []),
      ...(summary.outcomeTotal > 0
        ? [`Planted finding outcome as expected: ${summary.outcomeOk} of ${summary.outcomeTotal}.`]
        : []),
      ...(summary.findingsTotal > 0
        ? [
            `Planted findings handled as expected: ${summary.findingsOk} of ${summary.findingsTotal}.`,
          ]
        : []),
      `Rounds checks passed: ${summary.passed} of ${summary.cases}.`,
    ]
  })
}
