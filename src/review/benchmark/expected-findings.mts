import { verdictLines, type VerdictSummary } from './expected-verdict.mts'
import { ReviewError, SEVERITIES, type Finding, type Severity } from '../finding.mts'
import { BENCH_PILLARS } from '../guard.mts'
import type { Pillar } from '../pillar-name.mts'

/**
 * A finding the final output must hold: this `severity`, and a body that starts with `bodyPrefix`.
 * `pillar` names the pillar run (`bench`) the requirement belongs to; the other pillars' runs are
 * not graded on it. It is graded on the finding credited to that pillar's expected claim, not on
 * any finding of the run.
 */
export type RequiredFinding = { severity?: Severity; bodyPrefix?: string; pillar?: Pillar }

/** What a case claims of the final findings beyond the planted ones; graded by code, no judge. */
export type FindingChecksField = {
  /** At least one final finding has this severity and body prefix. */
  requiredFinding?: RequiredFinding
  /** No final finding is on any of these paths, at any severity. */
  forbiddenPaths?: string[]
}

/** The verdict on a case's finding checks, with what failed. */
export type FindingChecksGrade = { passed: boolean; problems: string[] }

export type FindingChecksSummary = { cases: number; passed: number }

const normalize = (path: string) => path.replace(/^\.\//u, '').replace(/^\/+/u, '')

/** Parses a case's optional `requiredFinding` and `forbiddenPaths`. */
export function parseFindingChecks(
  raw: Record<string, unknown>,
  where: string,
): FindingChecksField {
  const { requiredFinding, forbiddenPaths } = raw
  const out: FindingChecksField = {}
  if (requiredFinding !== undefined) {
    const { severity, bodyPrefix, pillar } = (requiredFinding ?? {}) as Record<string, unknown>
    const badSeverity =
      severity !== undefined && !(SEVERITIES as readonly unknown[]).includes(severity)
    const badPrefix =
      bodyPrefix !== undefined && (typeof bodyPrefix !== 'string' || bodyPrefix === '')
    const badPillar =
      pillar !== undefined && !(BENCH_PILLARS as readonly unknown[]).includes(pillar)
    if (
      typeof requiredFinding !== 'object' ||
      requiredFinding === null ||
      badSeverity ||
      badPrefix ||
      badPillar ||
      (severity === undefined && bodyPrefix === undefined)
    )
      throw new ReviewError(
        `${where}: requiredFinding must be { "severity"?: <severity>, "bodyPrefix"?: "<text>", "pillar"?: <pillar> } with a severity or a bodyPrefix`,
      )
    out.requiredFinding = {
      ...(severity === undefined ? {} : { severity: severity as Severity }),
      ...(bodyPrefix === undefined ? {} : { bodyPrefix: bodyPrefix as string }),
      ...(pillar === undefined ? {} : { pillar: pillar as Pillar }),
    }
  }
  if (forbiddenPaths !== undefined) {
    if (
      !Array.isArray(forbiddenPaths) ||
      forbiddenPaths.length === 0 ||
      forbiddenPaths.some((path) => typeof path !== 'string' || path === '')
    )
      throw new ReviewError(`${where}: forbiddenPaths must be a non-empty array of paths`)
    out.forbiddenPaths = forbiddenPaths as string[]
  }
  return out
}

/**
 * Grades the final findings against a case's checks; undefined when the case states none.
 * `requiredFrom` narrows `requiredFinding` to the findings credited to the planted claim; the
 * verifier passes them, so an unrelated finding with the same severity and prefix does not pass.
 */
export function gradeFindingChecks(
  item: FindingChecksField,
  findings: readonly Finding[],
  requiredFrom: readonly Finding[] = findings,
): FindingChecksGrade | undefined {
  const { requiredFinding, forbiddenPaths } = item
  if (requiredFinding === undefined && forbiddenPaths === undefined) return undefined
  const problems: string[] = []
  if (
    requiredFinding !== undefined &&
    !requiredFrom.some(
      (finding) =>
        (requiredFinding.severity === undefined || finding.severity === requiredFinding.severity) &&
        (requiredFinding.bodyPrefix === undefined ||
          finding.body.startsWith(requiredFinding.bodyPrefix)),
    )
  )
    problems.push(
      `no finding with severity ${requiredFinding.severity ?? 'any'} and a body starting "${requiredFinding.bodyPrefix ?? ''}"`,
    )
  const banned = new Set((forbiddenPaths ?? []).map(normalize))
  for (const finding of findings)
    if (finding.path !== undefined && banned.has(normalize(finding.path)))
      problems.push(`a ${finding.severity} finding is on ${finding.path}`)
  return { passed: problems.length === 0, problems }
}

/** Counts the graded cases; absent when none states a check. */
export function summarizeFindingChecks(
  grades: ReadonlyArray<FindingChecksGrade | undefined>,
): FindingChecksSummary | undefined {
  const graded = grades.filter((grade) => grade !== undefined)
  if (graded.length === 0) return undefined
  return { cases: graded.length, passed: graded.filter((grade) => grade.passed).length }
}

/** The summary line, apart from recall; nothing when no case states a check. */
export function renderFindingChecks(
  summary: FindingChecksSummary | undefined,
  label = '',
): string[] {
  return summary === undefined
    ? []
    : [
        '',
        `Findings as claimed${label}: ${summary.passed} of ${summary.cases} cases (the required severity and body prefix, and no finding on a forbidden path).`,
      ]
}

/** One line per pillar summary that has check cases; each names its pillar. */
export function findingChecksLines(
  summaries: ReadonlyArray<{ pillar: string; findingChecks?: FindingChecksSummary }>,
): string[] {
  return summaries.flatMap(({ pillar, findingChecks }) =>
    renderFindingChecks(findingChecks, ` (${pillar})`),
  )
}

/** The summary lines for the code-graded claims of the pillar summaries: verdicts, then finding checks. */
export function gradeLines(
  summaries: ReadonlyArray<{
    pillar: string
    verdict?: VerdictSummary
    findingChecks?: FindingChecksSummary
  }>,
): string[] {
  return [...verdictLines(summaries), ...findingChecksLines(summaries)]
}
