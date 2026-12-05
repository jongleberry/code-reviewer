import { ReviewError, type Finding } from '../finding.mts'
import type { Question } from '../question.mts'
import { VERDICTS, deriveVerdict, type Verdict } from '../render.mts'

/** The verdicts a case accepts, named as `post` names them; the review's verdict must be one of them. */
export type ExpectedVerdictField = { expectedVerdict?: Verdict[] }

/** The verdict a run's findings reach and whether the case accepts it. */
export type VerdictGrade = { expected: Verdict[]; computed: Verdict; passed: boolean }

/**
 * Parses a case's optional `expectedVerdict`: one verdict name (`Approve`, `Request Changes` or
 * `Comment`) or a non-empty array of distinct names, any one of which is accepted.
 */
export function parseExpectedVerdict(value: unknown, where: string): ExpectedVerdictField {
  if (value === undefined) return {}
  const list = Array.isArray(value) ? (value as unknown[]) : [value]
  const known = (entry: unknown): entry is Verdict => VERDICTS.some((name) => name === entry)
  if (list.length === 0 || !list.every(known) || new Set(list).size !== list.length)
    throw new ReviewError(
      `${where}: expectedVerdict must be one of ${VERDICTS.join(', ')} or a non-empty array of distinct ones`,
    )
  return { expectedVerdict: list }
}

/** Derives the verdict with the rules `post` uses; absent for a case that states no verdict. */
export function gradeVerdict(
  item: ExpectedVerdictField,
  findings: readonly Finding[],
  questions: readonly Question[] = [],
): VerdictGrade | undefined {
  if (item.expectedVerdict === undefined) return undefined
  const computed = deriveVerdict(findings, questions)
  return {
    expected: item.expectedVerdict,
    computed,
    passed: item.expectedVerdict.includes(computed),
  }
}

export type VerdictSummary = { cases: number; passed: number }

/** Counts the graded cases; absent when none states a verdict, so earlier summaries are unchanged. */
export function summarizeVerdicts(
  grades: ReadonlyArray<VerdictGrade | undefined>,
): VerdictSummary | undefined {
  const graded = grades.filter((grade) => grade !== undefined)
  if (graded.length === 0) return undefined
  return { cases: graded.length, passed: graded.filter((grade) => grade.passed).length }
}

/** One line per pillar summary that has verdict cases; each names its pillar. */
export function verdictLines(
  summaries: ReadonlyArray<{ pillar: string; verdict?: VerdictSummary }>,
): string[] {
  return summaries.flatMap(({ pillar, verdict }) => renderVerdicts(verdict, ` (${pillar})`))
}

/** The summary line, apart from recall; nothing when no case states a verdict. */
export function renderVerdicts(summary: VerdictSummary | undefined, label = ''): string[] {
  return summary === undefined
    ? []
    : [
        `Verdict as expected${label}: ${summary.passed} of ${summary.cases} (derived from the final findings and questions with the rules \`post\` uses).`,
      ]
}
