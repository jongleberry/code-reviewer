import { ReviewError, type Finding } from '../finding.mts'

/** The verdict on a case's `requiredFixText`: which final finding and field held one of the strings. */
export type RequiredFixGrade = { passed: boolean; matches: { finding: number; field: string }[] }

const FIELDS = ['fix', 'suggestion', 'prevent'] as const

/**
 * Parses a case's optional `requiredFixText`: literal strings of which at least one must appear
 * in a final finding's `fix`, `suggestion` or `prevent`, such as the name of a lint tool.
 */
export function parseRequiredFixText(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0)
    throw new ReviewError(`${where}: requiredFixText must be a non-empty array`)
  const seen = new Set<string>()
  return value.map((text: unknown): string => {
    if (typeof text !== 'string' || text === '')
      throw new ReviewError(`${where}: requiredFixText entries must be non-empty strings`)
    if (seen.has(text)) throw new ReviewError(`${where}: requiredFixText repeats ${text}`)
    seen.add(text)
    return text
  })
}

/** Passes when any final finding's `fix`, `suggestion` or `prevent` holds any listed string, ignoring case. */
export function gradeRequiredFix(
  required: readonly string[],
  findings: readonly Finding[],
): RequiredFixGrade {
  const wanted = required.map((text) => text.toLowerCase())
  const matches = findings.flatMap((finding, at) =>
    FIELDS.filter((field) => {
      const held = (finding[field] ?? '').toLowerCase()
      return wanted.some((text) => held.includes(text))
    }).map((field) => ({ finding: at, field })),
  )
  return { passed: matches.length > 0, matches }
}

/** The summary line for cases that list required fix text; nothing when none do. */
export function renderRequiredFix(passed: number, total: number): string[] {
  return total === 0
    ? []
    : [
        '',
        `Fixes with the required text: ${passed} of ${total} cases (a fix, suggestion or prevent line held a string the case requires).`,
      ]
}
