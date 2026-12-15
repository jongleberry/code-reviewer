import { isRecord, unknownKeys } from './settings-parse.mts'

/** The reasons `run` holds a finished review for a human instead of posting it. */
export const HOLD_RULES = ['unclear-intent', 'flagged', 'cut-short', 'partial-failure'] as const

export type HoldRule = (typeof HOLD_RULES)[number]

export type RunSettings = {
  hold: HoldRule[]
  /** Ignored run and security settings reported in problems. */
  removed: string[]
}

export const DEFAULT_RUN: RunSettings = {
  hold: [],
  removed: [],
}

export type RunConfig = {
  hold?: HoldRule[]
  removed?: string[]
}

/** Parses the `run` key. Every problem is reported; `run` refuses to start while any stands. */
export function parseRun(raw: unknown, where: string, problems: string[]): RunConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object`)
    return undefined
  }
  problems.push(...unknownKeys(raw, ['hold', 'rules'], where))
  const removed: string[] = []
  if ('rules' in raw) {
    removed.push(`${where} rules`)
    if (isRecord(raw.rules)) {
      problems.push(
        ...unknownKeys(raw.rules, [...HOLD_RULES, 'not-app-identity'], `${where} rules`),
      )
      if ('not-app-identity' in raw.rules) removed.push(`${where} rules.not-app-identity`)
    }
  }
  const hold: HoldRule[] = []
  if (Array.isArray(raw.hold)) {
    for (const name of raw.hold) {
      if (name === 'not-app-identity') {
        removed.push(`${where} hold.not-app-identity`)
        continue
      }
      const rule = HOLD_RULES.find((candidate) => candidate === name)
      if (rule === undefined) problems.push(`${where} hold: unknown rule ${JSON.stringify(name)}`)
      else hold.push(rule)
    }
  } else if (raw.hold !== undefined) problems.push(`${where} hold: must be an array`)
  return {
    ...(Array.isArray(raw.hold) && (raw.hold.length === 0 || hold.length > 0) ? { hold } : {}),
    ...(removed.length === 0 ? {} : { removed }),
  }
}
