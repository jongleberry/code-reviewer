import { isRecord, unknownKeys } from './settings-parse.mts'

/** The reasons `run` holds a finished review for a human instead of posting it. */
export const HOLD_RULES = [
  'unclear-intent',
  'flagged',
  'cut-short',
  'partial-failure',
  'not-app-identity',
] as const

export type HoldRule = (typeof HOLD_RULES)[number]

export type RunSettings = {
  rules: Record<HoldRule, boolean>
  /** Retired security settings reported by the machine and repository files. */
  removed: string[]
}

export const DEFAULT_RUN: RunSettings = {
  rules: {
    'unclear-intent': true,
    flagged: true,
    'cut-short': true,
    'partial-failure': true,
    'not-app-identity': true,
  },
  removed: [],
}

export type RunConfig = {
  rules?: Partial<Record<HoldRule, boolean>>
}

function parseRules(raw: unknown, where: string, problems: string[]) {
  const rules: Partial<Record<HoldRule, boolean>> = {}
  if (raw === undefined) return rules
  if (!isRecord(raw)) {
    problems.push(`${where} rules: must be an object`)
    return rules
  }
  problems.push(...unknownKeys(raw, HOLD_RULES, `${where} rules`))
  for (const rule of HOLD_RULES) {
    const value = raw[rule]
    if (typeof value === 'boolean') rules[rule] = value
    else if (value !== undefined) problems.push(`${where} rules: "${rule}" must be true or false`)
  }
  return rules
}

/** Parses the `run` key. Every problem is reported; `run` refuses to start while any stands. */
export function parseRun(raw: unknown, where: string, problems: string[]): RunConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object`)
    return undefined
  }
  problems.push(...unknownKeys(raw, ['rules'], where))
  return { rules: parseRules(raw.rules, where, problems) }
}
