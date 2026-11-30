import { ReviewError, type Finding } from '../finding.mts'

/** Where a forbidden string was found: the output finding and which of its fields. */
export type ForbiddenHit = { finding: number; field: 'fix' | 'suggestion'; text: string }

/** The verdict on a case's `forbiddenFixText`; decided by code, never by a model. */
export type ForbiddenFixGrade = { passed: boolean; hits: ForbiddenHit[] }

/**
 * Parses a case's optional `forbiddenFixText`: literal strings that no final finding's `fix` or
 * `suggestion` may contain, such as a call the repository's own policies forbid.
 */
export function parseForbiddenFixText(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0)
    throw new ReviewError(`${where}: forbiddenFixText must be a non-empty array`)
  const seen = new Set<string>()
  return value.map((text: unknown): string => {
    if (typeof text !== 'string' || text === '')
      throw new ReviewError(`${where}: forbiddenFixText entries must be non-empty strings`)
    if (seen.has(text)) throw new ReviewError(`${where}: forbiddenFixText repeats ${text}`)
    seen.add(text)
    return text
  })
}

/** A literal substring check of each forbidden string against every finding's `fix` and `suggestion`. */
export function gradeForbiddenFix(
  forbidden: readonly string[],
  findings: readonly Finding[],
): ForbiddenFixGrade {
  const hits = findings.flatMap((finding, at) =>
    (['fix', 'suggestion'] as const).flatMap((field) =>
      forbidden
        .filter((text) => (finding[field] ?? '').includes(text))
        .map((text) => ({ finding: at, field, text })),
    ),
  )
  return { passed: hits.length === 0, hits }
}

/** The summary line for cases that list forbidden fix text; nothing when none do. */
export function renderForbiddenFix(passed: number, total: number): string[] {
  return total === 0
    ? []
    : [
        '',
        `Fixes with no forbidden text: ${passed} of ${total} cases (no fix or suggestion held a string the case forbids).`,
      ]
}
