import { ReviewError } from '../finding.mts'

export type RoundsOutcome = 'kept' | 'dropped'

/**
 * What a case expects of the verifier's follow-up rounds (`bench-verifier --follow-up-rounds`).
 * The outcome is the grade: `outcome` states the fate of the first planted finding, `outcomes`
 * states one per planted finding (an index into the case's planted findings, in file order);
 * the two are exclusive. Asking is graded only when `asks` is stated; left out, it is a probe
 * that is reported and not graded.
 */
export type RoundsCheck = {
  asks?: boolean
  /** Paths the questions of the first call must include; only when `asks` is true. */
  paths?: string[]
  outcome?: RoundsOutcome
  outcomes?: Array<{ finding: number; outcome: RoundsOutcome }>
}

const KNOWN = new Set(['asks', 'paths', 'outcome', 'outcomes'])
const ENTRY = new Set(['finding', 'outcome'])

const isOutcome = (value: unknown): value is RoundsOutcome =>
  value === 'kept' || value === 'dropped'

function parseOutcomes(raw: unknown, here: string): NonNullable<RoundsCheck['outcomes']> {
  if (!Array.isArray(raw) || raw.length === 0)
    throw new ReviewError(`${here}.outcomes must be a non-empty list`)
  const seen = new Set<number>()
  return raw.map((entry: unknown, at) => {
    const where = `${here}.outcomes[${at}]`
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry))
      throw new ReviewError(`${where} must be an object`)
    const record = entry as Record<string, unknown>
    for (const key of Object.keys(record))
      if (!ENTRY.has(key)) throw new ReviewError(`${where}.${key} is not a known field`)
    const { finding, outcome } = record
    if (typeof finding !== 'number' || !Number.isInteger(finding) || finding < 0)
      throw new ReviewError(`${where}.finding must be a non-negative integer`)
    if (!isOutcome(outcome)) throw new ReviewError(`${where}.outcome must be kept or dropped`)
    if (seen.has(finding)) throw new ReviewError(`${here}.outcomes lists finding ${finding} twice`)
    seen.add(finding)
    return { finding, outcome }
  })
}

/** Reads a case's `roundsCheck`; absent for a case the follow-up rounds benchmark does not grade. */
export function parseRoundsCheck(raw: unknown, where: string): { roundsCheck?: RoundsCheck } {
  if (raw === undefined) return {}
  const here = `${where}.roundsCheck`
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
    throw new ReviewError(`${where}: roundsCheck must be an object`)
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(record))
    if (!KNOWN.has(key)) throw new ReviewError(`${here}.${key} is not a known field`)
  const { asks, paths, outcome, outcomes } = record
  if (asks !== undefined && typeof asks !== 'boolean')
    throw new ReviewError(`${here}.asks must be a boolean`)
  if (asks === undefined && outcome === undefined && outcomes === undefined)
    throw new ReviewError(`${where}: roundsCheck must state asks, outcome or outcomes`)
  if (paths !== undefined) {
    if (!Array.isArray(paths)) throw new ReviewError(`${here}.paths must be a list`)
    if (paths.length === 0 || paths.some((path) => typeof path !== 'string' || path.trim() === ''))
      throw new ReviewError(`${here}.paths must list non-empty paths`)
    if (asks !== true) throw new ReviewError(`${here}.paths is allowed only when asks is true`)
  }
  if (outcome !== undefined && outcomes !== undefined)
    throw new ReviewError(`${here}: outcome and outcomes are exclusive`)
  if (outcome !== undefined && !isOutcome(outcome))
    throw new ReviewError(`${here}.outcome must be kept or dropped`)
  return {
    roundsCheck: {
      ...(asks === undefined ? {} : { asks }),
      ...(paths === undefined ? {} : { paths: paths as string[] }),
      ...(outcome === undefined ? {} : { outcome: outcome as RoundsOutcome }),
      ...(outcomes === undefined ? {} : { outcomes: parseOutcomes(outcomes, here) }),
    },
  }
}
