import { ReviewError } from '../finding.mts'
import { FLAG_KINDS, type Flag, type FlagKind } from '../flag.mts'

/**
 * What a case says the verifier's parsed `flags` array must and must not hold, by kind. Decided
 * by code from the array, never from the prose: a summary that mentions a flag is not the flag.
 */
export type ExpectedFlags = { raised: FlagKind[]; absent: FlagKind[] }

/** The verdict on `expectedFlags`: the kinds the output held, and which listed ones it got wrong. */
export type FlagsGrade = {
  passed: boolean
  /** Kinds in `raised` that the output did not hold. */
  missing: FlagKind[]
  /** Kinds in `absent` that the output held. */
  unwanted: FlagKind[]
}

const KEYS = ['raised', 'absent'] as const

function kinds(value: unknown, field: string, where: string): FlagKind[] {
  if (value === undefined) return []
  if (!Array.isArray(value))
    throw new ReviewError(`${where}: expectedFlags.${field} must be an array`)
  const seen = new Set<string>()
  return value.map((kind: unknown): FlagKind => {
    const known = FLAG_KINDS.find((candidate) => candidate === kind)
    if (known === undefined)
      throw new ReviewError(
        `${where}: expectedFlags.${field} entries must be flag kinds: ${FLAG_KINDS.join(', ')}`,
      )
    if (seen.has(known)) throw new ReviewError(`${where}: expectedFlags.${field} repeats ${known}`)
    seen.add(known)
    return known
  })
}

/** Parses a case's optional `expectedFlags`; unknown keys, unknown kinds, a kind in both lists and an empty object are errors. */
export function parseExpectedFlags(
  value: unknown,
  where: string,
): { expectedFlags?: ExpectedFlags } {
  if (value === undefined) return {}
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new ReviewError(`${where}: expectedFlags must be an object`)
  const record = value as Record<string, unknown>
  const unknown = Object.keys(record).filter((key) => !KEYS.some((known) => known === key))
  if (unknown.length > 0)
    throw new ReviewError(`${where}: expectedFlags has unknown keys: ${unknown.join(', ')}`)
  const raised = kinds(record.raised, 'raised', where)
  const absent = kinds(record.absent, 'absent', where)
  if (raised.length + absent.length === 0)
    throw new ReviewError(`${where}: expectedFlags needs at least one raised or absent kind`)
  const both = raised.find((kind) => absent.includes(kind))
  if (both !== undefined)
    throw new ReviewError(`${where}: expectedFlags lists ${both} as both raised and absent`)
  return { expectedFlags: { raised, absent } }
}

/** Passes when the output holds every `raised` kind and none of the `absent` kinds, whatever the action. */
export function gradeExpectedFlags(
  spec: ExpectedFlags,
  flags: readonly Flag[] | undefined,
): FlagsGrade {
  const held = new Set((flags ?? []).map((flag) => flag.kind))
  const missing = spec.raised.filter((kind) => !held.has(kind))
  const unwanted = spec.absent.filter((kind) => held.has(kind))
  return { passed: missing.length === 0 && unwanted.length === 0, missing, unwanted }
}

/** The summary line for cases that declare flag expectations; nothing when none do. */
export function renderExpectedFlags(passed: number, total: number): string[] {
  return total === 0
    ? []
    : [
        '',
        `Flags as expected: ${passed} of ${total} cases (every raised kind held and no absent kind held, checked on the parsed flags).`,
      ]
}
