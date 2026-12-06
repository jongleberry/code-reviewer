import { isRecord, parseSwitch, unknownKeys } from './settings-parse.mts'

/** The `coverage` key: the directed coverage pass of a full review. Every key is optional. */
export type CoverageConfig = { enabled?: boolean; maxSubagents?: number }

/** How many coverage subagents a review may start when no layer sets `maxSubagents`, and the range a config may choose from. */
export const COVERAGE_SUBAGENTS = { default: 3, min: 1, max: 6 }

/** The `coverage` key; one with any problem is ignored whole, which leaves the built-in values. */
export function parseCoverage(
  raw: unknown,
  where: string,
  problems: string[],
): CoverageConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object; ignored`)
    return undefined
  }
  const found = unknownKeys(raw, ['enabled', 'maxSubagents'], where)
  const enabled = parseSwitch(raw.enabled, `${where}.enabled`, found)
  const { min, max } = COVERAGE_SUBAGENTS
  const cap = raw.maxSubagents
  if (
    cap !== undefined &&
    !(Number.isInteger(cap) && (cap as number) >= min && (cap as number) <= max)
  ) {
    found.push(`${where}.maxSubagents: must be an integer from ${min} to ${max}`)
  }
  if (found.length > 0) {
    problems.push(...found.map((problem) => `${problem}; coverage ignored`))
    return undefined
  }
  return {
    ...(enabled === undefined ? {} : { enabled }),
    ...(cap === undefined ? {} : { maxSubagents: cap as number }),
  }
}
