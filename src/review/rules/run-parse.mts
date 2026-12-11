import { isRecord, unknownKeys } from './settings-parse.mts'

/** The reasons `run` holds a finished review for a human instead of posting it. */
export const HOLD_RULES = [
  'unclear-intent',
  'flagged',
  'cut-short',
  'partial-failure',
  'not-app-identity',
  'text-too-long',
] as const

export type HoldRule = (typeof HOLD_RULES)[number]

export type RunSettings = {
  rules: Record<HoldRule, boolean>
  /** Removed settings the config still sets, as `<file> run <key>`; each is ignored. */
  removed: string[]
}

export const DEFAULT_RUN: RunSettings = {
  rules: {
    'unclear-intent': true,
    flagged: true,
    'cut-short': true,
    'partial-failure': true,
    'not-app-identity': true,
    'text-too-long': true,
  },
  removed: [],
}

/**
 * Settings that no longer do anything. A config that sets one is read without a problem, so
 * machines keep reviewing while their configs catch up; `run` lists each in `problems`.
 * Remove this acceptance with jongleberry/code-reviewer#433.
 */
const REMOVED_RULES = ['risky-change', 'large-change'] as const
const REMOVED_KEYS = ['riskyPaths', 'largeChange'] as const

export type RunConfig = {
  rules?: Partial<Record<HoldRule, boolean>>
  removed?: string[]
}

function parseRules(raw: unknown, where: string, problems: string[], removed: string[]) {
  const rules: Partial<Record<HoldRule, boolean>> = {}
  if (raw === undefined) return rules
  if (!isRecord(raw)) {
    problems.push(`${where} rules: must be an object`)
    return rules
  }
  problems.push(...unknownKeys(raw, [...HOLD_RULES, ...REMOVED_RULES], `${where} rules`))
  for (const rule of REMOVED_RULES) if (rule in raw) removed.push(`${where} rules.${rule}`)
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
  problems.push(...unknownKeys(raw, ['rules', ...REMOVED_KEYS], where))
  const removed: string[] = []
  const rules = parseRules(raw.rules, where, problems, removed)
  for (const key of REMOVED_KEYS) if (key in raw) removed.push(`${where} ${key}`)
  return {
    rules,
    ...(removed.length === 0 ? {} : { removed }),
  }
}
