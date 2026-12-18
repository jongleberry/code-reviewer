import type { Finding } from '../finding.mts'
import type { Flag } from '../flag.mts'
import { parseRoundsCheck, type RoundsCheck } from './follow-up-rounds-check.mts'
import { parseExpectedVerdict, type ExpectedVerdictField } from './expected-verdict.mts'
import { parseExpectedSummary, type ExpectedSummary } from './expected-summary.mts'
import {
  gradeExpectedFlags,
  parseExpectedFlags,
  renderExpectedFlags,
  type ExpectedFlags,
  type FlagsGrade,
} from './expected-flags.mts'
import {
  gradeForbiddenFix,
  parseForbiddenFixText,
  renderForbiddenFix,
  type ForbiddenFixGrade,
} from './forbidden-fix-text.mts'
import {
  gradeRequiredFix,
  parseRequiredFixText,
  renderRequiredFix,
  type RequiredFixGrade,
} from './required-fix-text.mts'

/** A case's text checks on the verifier's output; the fix checks are graded by code, `expectedSummary` by the judge. */
export type FixTextFields = ExpectedVerdictField & {
  /** Literal strings no final finding's `fix` or `suggestion` may contain. */
  forbiddenFixText?: string[]
  /** Literal strings of which at least one must appear in a final finding's `fix`, `suggestion` or `prevent`. */
  requiredFixText?: string[]
  /** The flag kinds the parsed `flags` array must and must not hold; graded by code. */
  expectedFlags?: ExpectedFlags
  /** What the summary, flags and questions must and must not claim. */
  expectedSummary?: ExpectedSummary
  /** What `bench-verifier --follow-up-rounds` grades: whether the verifier asks, about which paths, and the planted finding's fate. */
  roundsCheck?: RoundsCheck
}

export function parseFixTextFields(raw: Record<string, unknown>, where: string): FixTextFields {
  const forbiddenFixText = parseForbiddenFixText(raw.forbiddenFixText, where)
  const requiredFixText = parseRequiredFixText(raw.requiredFixText, where)
  return {
    ...(forbiddenFixText === undefined ? {} : { forbiddenFixText }),
    ...(requiredFixText === undefined ? {} : { requiredFixText }),
    ...parseExpectedFlags(raw.expectedFlags, where),
    ...parseExpectedSummary(raw.expectedSummary, where),
    ...parseRoundsCheck(raw.roundsCheck, where),
    ...parseExpectedVerdict(raw.expectedVerdict, where),
  }
}

/** The verdicts on a case's fix-text checks; a check the case does not list is absent. */
export type FixTextGrades = {
  forbiddenFix?: ForbiddenFixGrade
  requiredFix?: RequiredFixGrade
  flags?: FlagsGrade
}

export function gradeFixText(
  item: FixTextFields,
  findings: readonly Finding[],
  flags: readonly Flag[] | undefined,
): FixTextGrades {
  return {
    ...(item.forbiddenFixText === undefined
      ? {}
      : { forbiddenFix: gradeForbiddenFix(item.forbiddenFixText, findings) }),
    ...(item.requiredFixText === undefined
      ? {}
      : { requiredFix: gradeRequiredFix(item.requiredFixText, findings) }),
    ...(item.expectedFlags === undefined
      ? {}
      : { flags: gradeExpectedFlags(item.expectedFlags, flags) }),
  }
}

/** Cases that list each check, and how many passed it. */
export type FixTextSummary = {
  forbiddenFix: number
  forbiddenFixPassed: number
  requiredFix: number
  requiredFixPassed: number
  flags: number
  flagsPassed: number
}

export function summarizeFixText(scores: readonly FixTextGrades[]): FixTextSummary {
  const forbidden = scores.flatMap((score) => score.forbiddenFix ?? [])
  const required = scores.flatMap((score) => score.requiredFix ?? [])
  const flagged = scores.flatMap((score) => score.flags ?? [])
  return {
    forbiddenFix: forbidden.length,
    forbiddenFixPassed: forbidden.filter((grade) => grade.passed).length,
    requiredFix: required.length,
    requiredFixPassed: required.filter((grade) => grade.passed).length,
    flags: flagged.length,
    flagsPassed: flagged.filter((grade) => grade.passed).length,
  }
}

export function renderFixText(summary: FixTextSummary): string[] {
  return [
    ...renderForbiddenFix(summary.forbiddenFixPassed, summary.forbiddenFix),
    ...renderRequiredFix(summary.requiredFixPassed, summary.requiredFix),
    ...renderExpectedFlags(summary.flagsPassed, summary.flags),
  ]
}
