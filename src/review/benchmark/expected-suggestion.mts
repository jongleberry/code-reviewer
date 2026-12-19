import { ReviewError, type Finding } from '../finding.mts'

/**
 * What a case wants of a finding's `suggestion`: this exact replacement on these lines of this
 * file, or none at all. `startLine` is the first commented line when the replacement covers more
 * than the one `line`.
 */
export type ExpectedSuggestion =
  | { text: string; path: string; line: number; startLine?: number }
  | 'none'

/** The verdict on a case's `expectedSuggestion`; decided by code, never by a model. */
export type SuggestionGrade = { passed: boolean; problems: string[] }

const FENCE = '```suggestion'

/**
 * Parses a case's optional `expectedSuggestion`: `"none"` when the fix spans lines outside the
 * commented ones, or `{ "text": "<the lines that replace the commented ones>", "path", "line", "startLine"? }`.
 */
export function parseExpectedSuggestion(
  value: unknown,
  where: string,
): ExpectedSuggestion | undefined {
  if (value === undefined || value === 'none') return value
  const { text, path, line, startLine } = (value ?? {}) as Record<string, unknown>
  const isLine = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1
  if (
    typeof text !== 'string' ||
    text === '' ||
    typeof path !== 'string' ||
    path === '' ||
    !isLine(line) ||
    (startLine !== undefined && (!isLine(startLine) || startLine > line))
  )
    throw new ReviewError(
      `${where}: expectedSuggestion must be "none" or { "text": "<replacement>", "path": "<file>", "line": <last commented line>, "startLine"?: <first, at most line> }`,
    )
  return { text, path, line, ...(startLine === undefined ? {} : { startLine }) }
}

const trimEnd = (text: string) => text.replace(/\n+$/u, '')

/**
 * Passes when a final finding's `suggestion` equals the planted replacement and that finding sits on
 * the planted `path`, `line` and `startLine`, not on the deleted (`LEFT`) side where no suggestion block renders (or no finding has one for `"none"`), and no `body` or `fix` holds a suggestion block.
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
  } else {
    const same = findings.filter(
      (finding) =>
        finding.suggestion !== undefined && trimEnd(finding.suggestion) === trimEnd(expected.text),
    )
    const first = expected.startLine ?? expected.line
    if (same.length === 0) problems.push('no finding has the planted replacement as its suggestion')
    else if (
      !same.some(
        (finding) =>
          finding.side !== 'LEFT' &&
          finding.path === expected.path &&
          finding.line === expected.line &&
          (finding.startLine ?? finding.line) === first,
      )
    )
      problems.push(
        `the replacement is on ${same.map(where).join(', ')}, not ${expected.path}:${first}-${expected.line}`,
      )
  }
  return { passed: problems.length === 0, problems }
}

const where = (finding: Finding): string =>
  `${finding.path ?? 'no path'}:${finding.startLine ?? finding.line ?? '?'}-${finding.line ?? '?'}${finding.side === 'LEFT' ? ' (LEFT side)' : ''}`

/** The summary line for cases that state `expectedSuggestion`; nothing when none do. */
export function renderExpectedSuggestion(passed: number, total: number): string[] {
  return total === 0
    ? []
    : [
        '',
        `Suggestions as expected: ${passed} of ${total} cases (the exact replacement on the stated lines, or none, and no suggestion block in a body or fix).`,
      ]
}
