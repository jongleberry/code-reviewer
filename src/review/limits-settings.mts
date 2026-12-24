import {
  DEFAULT_MAX_COST_USD,
  INT_LIMITS,
  isCeiling,
  type LimitsConfig,
} from './rules/limits-parse.mts'
import type { RepoConfigs } from './rules/config.mts'
import { candidates, type MachineLayer } from './settings.mts'

export type LimitSettings = {
  /** The most a review may cost in US dollars before no further step starts. */
  maxCostUsd: number
  /** The machine layer that sets `maxCostUsd`; null when it is the built-in default. */
  maxCostFrom: MachineLayer
  /** Seconds a model run may take; the built-in value when no layer sets it. */
  runTimeoutSeconds: number
  /** Seconds a run may write no output before it is killed; absent when no layer sets it (stall detection off). */
  stallTimeoutSeconds?: number
  codexFullStallTimeoutSeconds?: number
  /** Seconds a Codex step may print nothing after a completed command; the built-in value when no layer sets it. */
  codexCommandIdleSeconds: number
  selectTimeoutSeconds: number
  contextDeadlineSeconds: number
  /** Pillars that run at once when `--jobs` is absent. */
  pillarJobs: number
  /** Reviews `dispatch` runs at once when `--jobs` is absent. */
  reviewJobs: number
  /** The machine layer whose `limits` key applies; null when none sets it. */
  from: MachineLayer
}

/**
 * The limits for `owner/name` (or `owner`), key by key: each key takes the value of the highest
 * machine layer that sets that key, so a narrower file that sets one key keeps the wider file's
 * other keys, a ceiling included. The reviewed repository's own file is never consulted, so it
 * cannot lift the ceiling.
 */
export function resolveLimits(configs: RepoConfigs, scope: string): LimitSettings {
  const layers = candidates(configs, scope, undefined).flatMap(([layer, config]) =>
    config?.limits === undefined || layer === 'repository file'
      ? []
      : [{ layer, limits: config.limits }],
  )
  const pick = <K extends keyof LimitsConfig>(key: K): LimitsConfig[K] | undefined =>
    layers.find(({ limits }) => limits[key] !== undefined)?.limits[key]
  const runTimeoutSeconds = pick('runTimeoutSeconds') ?? INT_LIMITS.runTimeoutSeconds.default
  const stallTimeoutSeconds = pick('stallTimeoutSeconds')

  const layerOf = (key: keyof LimitsConfig) =>
    layers.find(({ limits }) => limits[key] !== undefined)?.layer ?? 'built-in default'
  if (stallTimeoutSeconds !== undefined && stallTimeoutSeconds >= runTimeoutSeconds) {
    throw new Error(
      `limits.stallTimeoutSeconds (${stallTimeoutSeconds}, from the ${layerOf('stallTimeoutSeconds')}) must be less than limits.runTimeoutSeconds (${runTimeoutSeconds}, from the ${layerOf('runTimeoutSeconds')})`,
    )
  }
  const codexFullStallTimeoutSeconds = pick('codexFullStallTimeoutSeconds')
  if (
    codexFullStallTimeoutSeconds !== undefined &&
    (codexFullStallTimeoutSeconds >= runTimeoutSeconds ||
      (stallTimeoutSeconds !== undefined && codexFullStallTimeoutSeconds <= stallTimeoutSeconds))
  ) {
    throw new Error(
      `limits.codexFullStallTimeoutSeconds (${codexFullStallTimeoutSeconds}, from the ${layerOf('codexFullStallTimeoutSeconds')}) must exceed limits.stallTimeoutSeconds (${stallTimeoutSeconds ?? 'off'}, from the ${layerOf('stallTimeoutSeconds')}) and be less than limits.runTimeoutSeconds (${runTimeoutSeconds}, from the ${layerOf('runTimeoutSeconds')})`,
    )
  }
  const codexCommandIdleSeconds =
    pick('codexCommandIdleSeconds') ?? INT_LIMITS.codexCommandIdleSeconds.default
  // The built-in window never fires before a shorter run deadline, so only a configured one is checked.
  if (
    pick('codexCommandIdleSeconds') !== undefined &&
    codexCommandIdleSeconds >= runTimeoutSeconds
  ) {
    throw new Error(
      `limits.codexCommandIdleSeconds (${codexCommandIdleSeconds}, from the ${layerOf('codexCommandIdleSeconds')}) must be less than limits.runTimeoutSeconds (${runTimeoutSeconds}, from the ${layerOf('runTimeoutSeconds')})`,
    )
  }
  return {
    codexCommandIdleSeconds,
    ...(codexFullStallTimeoutSeconds === undefined ? {} : { codexFullStallTimeoutSeconds }),
    maxCostUsd: pick('maxCostUsd') ?? DEFAULT_MAX_COST_USD,
    maxCostFrom: layers.find(({ limits }) => limits.maxCostUsd !== undefined)?.layer ?? null,
    runTimeoutSeconds,
    ...(stallTimeoutSeconds === undefined ? {} : { stallTimeoutSeconds }),
    selectTimeoutSeconds: pick('selectTimeoutSeconds') ?? INT_LIMITS.selectTimeoutSeconds.default,
    contextDeadlineSeconds:
      pick('contextDeadlineSeconds') ?? INT_LIMITS.contextDeadlineSeconds.default,
    pillarJobs: pick('pillarJobs') ?? INT_LIMITS.pillarJobs.default,
    reviewJobs: pick('reviewJobs') ?? INT_LIMITS.reviewJobs.default,
    from: layers.find(({ limits }) => Object.keys(limits).length > 0)?.layer ?? null,
  }
}

/** `--max-cost USD`: a number above zero. Throws a message fit for a usage error. */
export function parseMaxCost(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const usd = value.trim() === '' ? Number.NaN : Number(value)
  if (!isCeiling(usd)) throw new Error('--max-cost must be a number of US dollars greater than 0.')
  return usd
}
