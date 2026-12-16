import type { Prices } from '../../harness/pricing.mts'
import { HARNESS_NAMES } from '../../harness/registry.mts'
import { modelConfigProblems } from '../models-check.mts'
import { TIERS, isStepName, type Candidate, type ModelConfig, type Tier } from '../models.mts'
import { isRecord, unknownKeys } from './settings-parse.mts'

const isTier = (value: unknown): value is Tier => TIERS.some((tier) => tier === value)

function candidate(raw: unknown, where: string, problems: string[]): Candidate | undefined {
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object with "harness" and "model"`)
    return undefined
  }
  const before = problems.length
  problems.push(
    ...unknownKeys(
      raw,
      ['harness', 'model', 'readsOutsideCheckout', 'noToolsShell', 'webAccess'],
      where,
    ),
  )
  const { harness, model } = raw
  if (typeof harness !== 'string' || !HARNESS_NAMES.includes(harness)) {
    problems.push(`${where}: "harness" must be one of ${HARNESS_NAMES.join(', ')}`)
  }
  if (typeof model !== 'string' || model.trim() === '') {
    problems.push(`${where}: "model" must be a non-empty string`)
  }
  // Accept the deprecated noToolsShell key above, but leave it out of the model plan.
  if (raw.readsOutsideCheckout !== undefined && raw.readsOutsideCheckout !== true) {
    problems.push(`${where}: "readsOutsideCheckout" must be true when set`)
  }
  if (
    raw.webAccess !== undefined &&
    (raw.webAccess !== true || harness !== 'codex' || raw.readsOutsideCheckout !== true)
  ) {
    problems.push(
      `${where}: "webAccess" must be true and requires codex with readsOutsideCheckout: true`,
    )
  }
  if (problems.length !== before || typeof harness !== 'string' || typeof model !== 'string')
    return undefined
  return {
    harness,
    model,
    ...(raw.webAccess === true && { webAccess: true }),
    ...(raw.readsOutsideCheckout === true ? { readsOutsideCheckout: true } : {}),
  }
}

function candidates(raw: unknown, where: string, problems: string[]): Candidate[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push(`${where}: must be a non-empty list of {harness, model}`)
    return undefined
  }
  const list = raw.map((entry, at) => candidate(entry, `${where}[${at}]`, problems))
  return list.every((entry) => entry !== undefined) ? (list as Candidate[]) : undefined
}

function parseTiers(raw: unknown, where: string, problems: string[]): ModelConfig['tiers'] {
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object`)
    return undefined
  }
  problems.push(...unknownKeys(raw, TIERS, where))
  const tiers: Partial<Record<Tier, Candidate[]>> = {}
  for (const tier of TIERS) {
    if (raw[tier] === undefined) continue
    const list = candidates(raw[tier], `${where}.${tier}`, problems)
    if (list !== undefined) tiers[tier] = list
  }
  return tiers
}

function parseSteps(raw: unknown, where: string, problems: string[]): ModelConfig['steps'] {
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object`)
    return undefined
  }
  const names = Object.keys(raw).filter(isStepName)
  problems.push(...unknownKeys(raw, names, where))
  const steps: NonNullable<ModelConfig['steps']> = {}
  for (const step of names) {
    const value = raw[step]
    if (typeof value === 'string') {
      if (isTier(value)) steps[step] = value
      else problems.push(`${where}.${step}: unknown tier "${value}"; use ${TIERS.join(', ')}`)
      continue
    }
    const list = candidates(value, `${where}.${step}`, problems)
    if (list !== undefined) steps[step] = list
  }
  return steps
}

function parsePrices(raw: unknown, where: string, problems: string[]): Prices | undefined {
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object keyed by model id`)
    return undefined
  }
  const keys = ['input', 'cachedInput', 'output', 'cacheWrite']
  for (const [id, price] of Object.entries(raw)) {
    const path = `${where}.${id}`
    if (!id.trim() || !isRecord(price)) {
      problems.push(`${path}: expected a model id and a price object`)
      continue
    }
    problems.push(...unknownKeys(price, keys, path))
    for (const key of keys) {
      const value = price[key]
      if (key === 'cacheWrite' && value === undefined) continue
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
        problems.push(`${path}.${key}: expected non-negative USD per million tokens`)
    }
  }
  return raw as Prices
}

function parseRetry(raw: unknown, where: string, problems: string[]): ModelConfig['retry'] {
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object`)
    return undefined
  }
  problems.push(...unknownKeys(raw, ['maxWaitSeconds'], where))
  const wait = raw.maxWaitSeconds
  if (!Number.isInteger(wait) || (wait as number) < 0) {
    problems.push(`${where}.maxWaitSeconds: must be a whole number of seconds, 0 or more`)
    return undefined
  }
  return { maxWaitSeconds: wait as number }
}

/**
 * The `models` key: tiers (ordered fallback lists), the steps that use a tier or their own list,
 * and the rate-limit wait budget. A key with any problem is ignored whole, so a typo cannot
 * quietly send a step to a model nobody chose.
 */
export function parseModels(
  raw: unknown,
  where: string,
  problems: string[],
): ModelConfig | undefined {
  if (raw === undefined) return undefined
  if (!isRecord(raw)) {
    problems.push(`${where}: must be an object; ignored`)
    return undefined
  }
  const found: string[] = []
  found.push(...unknownKeys(raw, ['tiers', 'steps', 'retry', 'prices', 'webAccessBots'], where))
  const tiers = raw.tiers === undefined ? undefined : parseTiers(raw.tiers, `${where}.tiers`, found)
  const steps = raw.steps === undefined ? undefined : parseSteps(raw.steps, `${where}.steps`, found)
  const retry = raw.retry === undefined ? undefined : parseRetry(raw.retry, `${where}.retry`, found)
  const prices =
    raw.prices === undefined ? undefined : parsePrices(raw.prices, `${where}.prices`, found)
  const bots = raw.webAccessBots
  const validBots =
    Array.isArray(bots) &&
    bots.every((login: unknown) => typeof login === 'string' && /^[a-z0-9-]+\[bot\]$/iu.test(login))
  if (bots !== undefined && !validBots)
    found.push(`${where}.webAccessBots: expected a list of GitHub bot logins ending in [bot]`)
  const config: ModelConfig = {
    ...(validBots && { webAccessBots: bots }),
    ...(prices && { prices }),
    ...(tiers === undefined ? {} : { tiers }),
    ...(steps === undefined ? {} : { steps }),
    ...(retry === undefined ? {} : { retry }),
  }
  if (found.length === 0) found.push(...modelConfigProblems(config).map((m) => `${where}: ${m}`))
  if (found.length > 0) {
    problems.push(...found.map((problem) => `${problem}; models ignored`))
    return undefined
  }
  return config
}
