import { ReviewError } from '../finding.mts'

/**
 * What a case expects of the verifier's follow-up rounds (`bench-verifier --follow-up-rounds`):
 * whether its first call asks, which paths the questions name, and whether the planted finding
 * (the first finding in the case's planted findings) survives to the final output.
 */
export type RoundsCheck = {
  asks: boolean
  /** Paths the questions of the first call must include; only when `asks` is true. */
  paths?: string[]
  outcome?: 'kept' | 'dropped'
}

const KNOWN = new Set(['asks', 'paths', 'outcome'])

/** Reads a case's `roundsCheck`; absent for a case the follow-up rounds benchmark does not grade. */
export function parseRoundsCheck(raw: unknown, where: string): { roundsCheck?: RoundsCheck } {
  if (raw === undefined) return {}
  const here = `${where}.roundsCheck`
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
    throw new ReviewError(`${where}: roundsCheck must be an object`)
  const record = raw as Record<string, unknown>
  for (const key of Object.keys(record))
    if (!KNOWN.has(key)) throw new ReviewError(`${here}.${key} is not a known field`)
  if (typeof record.asks !== 'boolean') throw new ReviewError(`${here}.asks must be a boolean`)
  const { asks, paths, outcome } = record
  if (paths !== undefined) {
    if (!Array.isArray(paths)) throw new ReviewError(`${here}.paths must be a list`)
    if (paths.length === 0 || paths.some((path) => typeof path !== 'string' || path.trim() === ''))
      throw new ReviewError(`${here}.paths must list non-empty paths`)
    if (!asks) throw new ReviewError(`${here}.paths is allowed only when asks is true`)
  }
  if (outcome !== undefined && outcome !== 'kept' && outcome !== 'dropped')
    throw new ReviewError(`${here}.outcome must be kept or dropped`)
  return {
    roundsCheck: {
      asks,
      ...(paths === undefined ? {} : { paths: paths as string[] }),
      ...(outcome === undefined ? {} : { outcome }),
    },
  }
}
