import type { Finding } from '../finding.mts'
import type { Flag } from '../flag.mts'
import type { Impact } from '../impact.mts'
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
  gradeExpectedImpact,
  parseExpectedImpact,
  renderExpectedImpact,
  type ExpectedImpactField,
  type ImpactGrade,
} from './expected-impact.mts'
import {
  gradeForbiddenFix,
  parseForbiddenFixText,
  renderForbiddenFix,
  type ForbiddenFixGrade,
} from './forbidden-fix-text.mts'
import {
  gradeExpectedSuggestion,
  parseExpectedSuggestion,
  renderExpectedSuggestion,
  type ExpectedSuggestion,
  type SuggestionGrade,
} from './expected-suggestion.mts'
import {
  gradeFindingChecks,
  parseFindingChecks,
  renderFindingChecks,
  type FindingChecksField,
  type FindingChecksGrade,
} from './expected-findings.mts'
import {
  gradeRequiredFix,
  parseRequiredFixText,
  renderRequiredFix,
  type RequiredFixGrade,
} from './required-fix-text.mts'

/** A case's text checks on the verifier's output; the fix checks are graded by code, `expectedSummary` by the judge. */
export type FixTextFields = ExpectedVerdictField &
  ExpectedImpactField &
  FindingChecksField & {
    /** Literal strings no final finding's `fix` or `suggestion` may contain. */
    forbiddenFixText?: string[]
    /** Literal strings of which at least one must appear in a final finding's `fix`, `suggestion` or `prevent`. */
    requiredFixText?: string[]
    /** The flag kinds the parsed `flags` array must and must not hold; graded by code. */
    expectedFlags?: ExpectedFlags
    /** The `suggestion` the verifier's final findings must carry: the exact replacement, or `"none"`. */
    expectedSuggestion?: ExpectedSuggestion
    /** What the summary, flags and questions must and must not claim. */
    expectedSummary?: ExpectedSummary
    /** What `bench-verifier --follow-up-rounds` grades: whether the verifier asks, about which paths, and the planted finding's fate. */
    roundsCheck?: RoundsCheck
  }

export function parseFixTextFields(raw: Record<string, unknown>, where: string): FixTextFields {
  const forbiddenFixText = parseForbiddenFixText(raw.forbiddenFixText, where)
  const requiredFixText = parseRequiredFixText(raw.requiredFixText, where)
  const expectedSuggestion = parseExpectedSuggestion(raw.expectedSuggestion, where)
  return {
    ...(expectedSuggestion === undefined ? {} : { expectedSuggestion }),
    ...(forbiddenFixText === undefined ? {} : { forbiddenFixText }),
    ...(requiredFixText === undefined ? {} : { requiredFixText }),
    ...parseExpectedFlags(raw.expectedFlags, where),
    ...parseExpectedImpact(raw.expectedImpact, where),
    ...parseExpectedSummary(raw.expectedSummary, where),
    ...parseRoundsCheck(raw.roundsCheck, where),
    ...parseExpectedVerdict(raw.expectedVerdict, where),
    ...parseFindingChecks(raw, where),
  }
}

/** The verdicts on a case's fix-text checks; a check the case does not list is absent. */
export type FixTextGrades = {
  forbiddenFix?: ForbiddenFixGrade
  requiredFix?: RequiredFixGrade
  flags?: FlagsGrade
  impact?: ImpactGrade
  suggestion?: SuggestionGrade
  findingChecks?: FindingChecksGrade
}

export function gradeFixText(
  item: FixTextFields,
  findings: readonly Finding[],
  flags: readonly Flag[] | undefined,
  creditedAt?: readonly number[],
  impact?: Impact,
): FixTextGrades {
  const credited = creditedAt && [...new Set(creditedAt)].map((at) => findings[at] as Finding)
  const findingChecks = gradeFindingChecks(item, findings, credited)
  return {
    ...(findingChecks === undefined ? {} : { findingChecks }),
    ...(item.forbiddenFixText === undefined
      ? {}
      : { forbiddenFix: gradeForbiddenFix(item.forbiddenFixText, findings) }),
    ...(item.requiredFixText === undefined
      ? {}
      : { requiredFix: gradeRequiredFix(item.requiredFixText, findings) }),
    ...(item.expectedFlags === undefined
      ? {}
      : { flags: gradeExpectedFlags(item.expectedFlags, flags) }),
    ...(item.expectedImpact === undefined
      ? {}
      : { impact: gradeExpectedImpact(item.expectedImpact, impact) }),
    ...(item.expectedSuggestion === undefined
      ? {}
      : { suggestion: gradeExpectedSuggestion(item.expectedSuggestion, findings) }),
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
  impact: number
  impactPassed: number
  suggestion: number
  suggestionPassed: number
  findingChecks: number
  findingChecksPassed: number
}

export function summarizeFixText(scores: readonly FixTextGrades[]): FixTextSummary {
  const forbidden = scores.flatMap((score) => score.forbiddenFix ?? [])
  const required = scores.flatMap((score) => score.requiredFix ?? [])
  const flagged = scores.flatMap((score) => score.flags ?? [])
  const impacts = scores.flatMap((score) => score.impact ?? [])
  const suggestions = scores.flatMap((score) => score.suggestion ?? [])
  const checked = scores.flatMap((score) => score.findingChecks ?? [])
  return {
    findingChecks: checked.length,
    findingChecksPassed: checked.filter((grade) => grade.passed).length,
    suggestion: suggestions.length,
    suggestionPassed: suggestions.filter((grade) => grade.passed).length,
    forbiddenFix: forbidden.length,
    forbiddenFixPassed: forbidden.filter((grade) => grade.passed).length,
    requiredFix: required.length,
    requiredFixPassed: required.filter((grade) => grade.passed).length,
    flags: flagged.length,
    flagsPassed: flagged.filter((grade) => grade.passed).length,
    impact: impacts.length,
    impactPassed: impacts.filter((grade) => grade.passed).length,
  }
}

export function renderFixText(summary: FixTextSummary): string[] {
  return [
    ...renderForbiddenFix(summary.forbiddenFixPassed, summary.forbiddenFix),
    ...renderRequiredFix(summary.requiredFixPassed, summary.requiredFix),
    ...renderExpectedFlags(summary.flagsPassed, summary.flags),
    ...renderExpectedImpact(summary.impactPassed, summary.impact),
    ...renderExpectedSuggestion(summary.suggestionPassed, summary.suggestion),
    ...renderFindingChecks(
      summary.findingChecks === 0
        ? undefined
        : { cases: summary.findingChecks, passed: summary.findingChecksPassed },
    ),
  ]
}
