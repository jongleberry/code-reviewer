import { isRecord, unknownKeys } from './settings-parse.mts'

/** The `completion` key: the pass that reads what a cut-off pillar missed. Every key is optional. */
export type CompletionConfig = { maxSubagents?: number }

/** How many completion subagents a review may start when no layer sets `maxSubagents`, and the range a config may choose from; 0 switches the pass off. */
export const COMPLETION_SUBAGENTS = { default: 3, min: 0, max: 6 }

/** The `completion` key; one with any problem is ignored whole, which leaves the built-in value. */
export function parseCompletion(
  raw: unknown,
  where: string,
  problems: string[],
): CompletionConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object; ignored`)
    return undefined
  }
  const found = unknownKeys(raw, ['maxSubagents'], where)
  const { min, max } = COMPLETION_SUBAGENTS
  const cap = raw.maxSubagents
  if (
    cap !== undefined &&
    !(Number.isInteger(cap) && (cap as number) >= min && (cap as number) <= max)
  ) {
    found.push(`${where}.maxSubagents: must be an integer from ${min} to ${max}`)
  }
  if (found.length > 0) {
    problems.push(...found.map((problem) => `${problem}; completion ignored`))
    return undefined
  }
  return cap === undefined ? {} : { maxSubagents: cap as number }
}
