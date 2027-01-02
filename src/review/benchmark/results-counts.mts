import { ReviewError } from '../finding.mts'

/** Grades kept apart from the main count, each absent when the case declares none. */
export const SIDE_GRADES = [
  'verdict',
  'summary',
  'flags',
  'impact',
  'threads',
  'suggestion',
  'forbiddenFix',
  'requiredFix',
  'findingChecks',
] as const
type SideGrade = (typeof SIDE_GRADES)[number]
type Tally = { passed: number; total: number }

/** A tally of graded attempts: `passed` of `total` units over `attempts` attempts. */
export type Counts = {
  attempts: number
  passed: number
  total: number
  /** The `expectedVerdict` passes; absent when the case declares no verdict. */
  verdict?: Tally
  /** The `expectedSummary` passes (`bench-verifier`); absent when the case declares none. */
  summary?: Tally
  /** The `expectedFlags` passes (`bench-verifier`), checked by code; absent when the case declares none. */
  flags?: Tally
  /** The `expectedImpact` passes (`bench-verifier`), checked by code; absent when the case declares none. */
  impact?: Tally
  /** The earlier findings of a follow-up case judged `fixed` or `open` as expected (`bench-verifier`), one unit per finding. */
  threads?: Tally
  /** The `expectedSuggestion` passes (`bench-verifier`), checked by code; absent when the case declares none. */
  suggestion?: Tally
  /** The `forbiddenFixText` passes (`bench-verifier`), checked by code; absent when the case declares none. */
  forbiddenFix?: Tally
  /** The `requiredFixText` passes (`bench-verifier`), checked by code; absent when the case declares none. */
  requiredFix?: Tally
  /** The `requiredFinding` and `forbiddenPaths` passes, checked by code; absent when the case declares none. */
  findingChecks?: Tally
}

const sideOf = (grade: SideGrade, tally: Tally) => ({
  [grade]: { passed: tally.passed, total: tally.total },
})

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0

export function fail(file: string, key: string, problem: string): never {
  throw new ReviewError(`${file}: ${key} ${problem}`)
}

export function parseCounts(value: unknown, file: string, key: string): Counts {
  if (!isObject(value)) return fail(file, key, 'must be an object')
  const { attempts, passed, total } = value
  if (!isCount(attempts) || attempts < 1)
    fail(file, `${key}.attempts`, 'must be a positive integer')
  if (!isCount(passed)) fail(file, `${key}.passed`, 'must be a non-negative integer')
  if (!isCount(total) || passed > total)
    fail(file, `${key}.total`, 'must be an integer of at least passed')
  const sides = SIDE_GRADES.map((grade) => {
    const tally = value[grade]
    if (tally === undefined) return {}
    if (!isObject(tally) || !isCount(tally.passed) || !isCount(tally.total))
      return fail(file, `${key}.${grade}`, 'must be { passed, total } of non-negative integers')
    if (tally.passed > tally.total) fail(file, `${key}.${grade}`, 'has more passed than total')
    return sideOf(grade, tally as Tally)
  })
  return Object.assign({ attempts, passed, total }, ...sides) as Counts
}

const add = (parts: readonly Tally[]): Tally => ({
  passed: parts.reduce((sum, part) => sum + part.passed, 0),
  total: parts.reduce((sum, part) => sum + part.total, 0),
})

/** Sums tallies; a side grade's counts are kept only when some run has them. */
export function totals(parts: readonly Counts[]): Counts {
  const sides = SIDE_GRADES.map((grade) => {
    const tallies = parts.flatMap((part) => part[grade] ?? [])
    return tallies.length === 0 ? {} : sideOf(grade, add(tallies))
  })
  return Object.assign(
    { attempts: parts.reduce((sum, part) => sum + part.attempts, 0), ...add(parts) },
    ...sides,
  ) as Counts
}
