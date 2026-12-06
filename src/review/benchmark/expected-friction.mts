import { ReviewError } from '../finding.mts'
import { FRICTION_KINDS, type Friction, type FrictionKind } from '../friction.mts'
import { PILLARS, type Pillar } from '../pillar-name.mts'
import type { EvalCase } from './cases.mts'
import { appliesToPillar } from './pillar-applies.mts'

/**
 * What a case expects of the friction a pillar run reports: `none` (the run reports none, whichever
 * pillar the case applies to), or one pillar and the kinds of which it must report at least one.
 */
export type ExpectedFriction = 'none' | { pillar: Pillar; kinds: FrictionKind[] }

export type ExpectedFrictionField = { expectedFriction?: ExpectedFriction }

/** Parses a case's optional `expectedFriction`: `"none"`, or `{ pillar, kinds }` with a non-empty list of kinds. */
export function parseExpectedFriction(value: unknown, where: string): ExpectedFrictionField {
  if (value === undefined) return {}
  if (value === 'none') return { expectedFriction: 'none' }
  const record = (typeof value === 'object' && value !== null ? value : {}) as {
    pillar?: unknown
    kinds?: unknown
  }
  const pillar = PILLARS.find((name) => name === record.pillar)
  const kinds = record.kinds
  const valid =
    Array.isArray(kinds) &&
    kinds.length > 0 &&
    kinds.every((kind) => FRICTION_KINDS.some((known) => known === kind))
  if (pillar === undefined || !valid)
    throw new ReviewError(
      `${where}: expectedFriction must be "none" or { pillar, kinds } with a non-empty list of friction kinds`,
    )
  return { expectedFriction: { pillar, kinds: kinds as FrictionKind[] } }
}

/** One case's friction verdict for one pillar, decided by code, never by a model. */
export type FrictionCase = {
  id: string
  expected: string
  reported: Friction[]
  passed: boolean
}

/** What the case expects of one pillar's run; absent when it states nothing for that pillar. */
export function expectedFrictionFor(item: EvalCase, pillar: Pillar): ExpectedFriction | undefined {
  const wanted = item.expectedFriction
  if (wanted === undefined) return undefined
  if (wanted === 'none') return appliesToPillar(item, pillar) ? wanted : undefined
  return wanted.pillar === pillar ? wanted : undefined
}

/** Grades the friction a saved run reported (absent in an older result or a run that reported none). */
export function gradeFriction(
  item: EvalCase,
  wanted: ExpectedFriction,
  reported: readonly Friction[] = [],
): FrictionCase {
  const kinds = wanted === 'none' ? [] : wanted.kinds
  return {
    id: item.id,
    expected: wanted === 'none' ? 'none' : `one of ${kinds.join(', ')}`,
    reported: [...reported],
    passed:
      wanted === 'none'
        ? reported.length === 0
        : reported.some((entry) => kinds.includes(entry.kind)),
  }
}

/** Markdown lines for the summary: for each graded case, whether the run's friction was as expected. */
function frictionNotes(
  entries: readonly { pillar: Pillar; frictionCases: readonly FrictionCase[] }[],
) {
  return entries.flatMap(({ pillar, frictionCases }) =>
    frictionCases.map((item) => {
      const seen =
        item.reported.length === 0
          ? 'none reported'
          : `reported ${item.reported.map((entry) => `${entry.kind} (${entry.what})`).join('; ')}`
      return `- ${pillar} ${item.id}: ${item.passed ? 'as expected' : 'NOT as expected'}: expected ${item.expected}, ${seen}`
    }),
  )
}

/** The summary's Friction section; nothing when no case states an expectation. */
export function frictionSection(
  report: readonly { summary: { pillar: Pillar }; frictionCases: readonly FrictionCase[] }[],
): string[] {
  const notes = frictionNotes(
    report.map(({ summary, frictionCases }) => ({ pillar: summary.pillar, frictionCases })),
  )
  return notes.length === 0 ? [] : ['Friction:', notes.join('\n')]
}
