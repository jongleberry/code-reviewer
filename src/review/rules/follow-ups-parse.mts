import { isRecord, unknownKeys } from './settings-parse.mts'

/** The `followUps` key: the rounds of questions the verifier may send to fresh subagents. Every key is optional. */
export type FollowUpsConfig = { rounds?: number }

/** How many follow-up rounds a full review may run when no layer sets `rounds`, and the range a config may choose from. */
export const FOLLOW_UP_ROUNDS = { default: 1, min: 0, max: 3 }

/** The `followUps` key; one with any problem is ignored whole, which leaves the built-in value. */
export function parseFollowUps(
  raw: unknown,
  where: string,
  problems: string[],
): FollowUpsConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object; ignored`)
    return undefined
  }
  const found = unknownKeys(raw, ['rounds'], where)
  const { min, max } = FOLLOW_UP_ROUNDS
  const rounds = raw.rounds
  if (
    rounds !== undefined &&
    !(Number.isInteger(rounds) && (rounds as number) >= min && (rounds as number) <= max)
  ) {
    found.push(`${where}.rounds: must be an integer from ${min} to ${max}`)
  }
  if (found.length > 0) {
    problems.push(...found.map((problem) => `${problem}; followUps ignored`))
    return undefined
  }
  return rounds === undefined ? {} : { rounds: rounds as number }
}
