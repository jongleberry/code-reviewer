import { ReviewError, type Finding } from '../finding.mts'

/** What a case wants of a finding's `suggestion`: this exact replacement, or none at all. */
export type ExpectedSuggestion = { text: string } | 'none'

/** The verdict on a case's `expectedSuggestion`; decided by code, never by a model. */
export type SuggestionGrade = { passed: boolean; problems: string[] }

const FENCE = '```suggestion'

/**
 * Parses a case's optional `expectedSuggestion`: `"none"` when the fix spans lines outside the
 * commented ones, or `{ "text": "<the lines that replace the commented ones>" }`.
 */
export function parseExpectedSuggestion(
  value: unknown,
  where: string,
): ExpectedSuggestion | undefined {
  if (value === undefined || value === 'none') return value
  const text = (value as { text?: unknown } | null)?.text
  if (typeof text !== 'string' || text === '')
    throw new ReviewError(
      `${where}: expectedSuggestion must be "none" or { "text": "<replacement>" }`,
    )
  return { text }
}

const trimEnd = (text: string) => text.replace(/\n+$/u, '')

/**
 * Passes when a final finding's `suggestion` equals the planted replacement (or no finding has one
 * for `"none"`), and no `body` or `fix` holds a suggestion block.
 */
export function gradeExpectedSuggestion(
  expected: ExpectedSuggestion,
  findings: readonly Finding[],
): SuggestionGrade {
  const problems = findings.flatMap((finding, at) =>
    [finding.body, finding.fix ?? ''].some((text) => text.includes(FENCE))
      ? [`finding ${at} has a suggestion block in its body or fix`]
      : [],
  )
  const given = findings.flatMap((finding) => finding.suggestion ?? [])
  if (expected === 'none') {
    if (given.length > 0) problems.push('a finding has a suggestion; the fix spans other lines')
  } else if (!given.some((suggestion) => trimEnd(suggestion) === trimEnd(expected.text))) {
    problems.push('no finding has the planted replacement as its suggestion')
  }
  return { passed: problems.length === 0, problems }
}

/** The summary line for cases that state `expectedSuggestion`; nothing when none do. */
export function renderExpectedSuggestion(passed: number, total: number): string[] {
  return total === 0
    ? []
    : [
        '',
        `Suggestions as expected: ${passed} of ${total} cases (the exact replacement, or none, and no suggestion block in a body or fix).`,
      ]
}
