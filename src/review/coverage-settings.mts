import { COVERAGE_SUBAGENTS, type CoverageConfig } from './rules/coverage-parse.mts'
import type { RepoConfigs } from './rules/config.mts'
import { candidates, type MachineLayer } from './settings.mts'

export type CoverageSettings = {
  /** Whether a full review runs the coverage pass: on unless a machine layer switches it off. */
  enabled: boolean
  /** The most coverage subagents one review starts. */
  maxSubagents: number
  /** The machine layer that sets either key; null when both are built-in. */
  from: MachineLayer
}

/**
 * The coverage settings for `owner/name`, key by key: each takes the value of the highest machine
 * layer that sets it. The reviewed repository's own file is never consulted: the pass spends the
 * operator's money.
 */
export function resolveCoverage(configs: RepoConfigs, scope: string): CoverageSettings {
  const layers = candidates(configs, scope, undefined).flatMap(([layer, config]) =>
    config?.coverage === undefined || layer === 'repository file'
      ? []
      : [{ layer, coverage: config.coverage }],
  )
  const pick = <K extends keyof CoverageConfig>(key: K): CoverageConfig[K] | undefined =>
    layers.find(({ coverage }) => coverage[key] !== undefined)?.coverage[key]
  return {
    enabled: pick('enabled') ?? true,
    maxSubagents: pick('maxSubagents') ?? COVERAGE_SUBAGENTS.default,
    from: layers.find(({ coverage }) => Object.keys(coverage).length > 0)?.layer ?? null,
  }
}
