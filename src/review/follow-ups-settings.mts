import { FOLLOW_UP_ROUNDS } from './rules/follow-ups-parse.mts'
import type { RepoConfigs } from './rules/config.mts'
import { candidates, type MachineLayer } from './settings.mts'

export type FollowUpsSettings = {
  /** The most follow-up rounds a full review runs; 0 switches them off. */
  rounds: number
  /** The machine layer that sets it; null when it is built-in. */
  from: MachineLayer
}

/**
 * The follow-up settings for `owner/name`: the value of the highest machine layer that sets it.
 * The reviewed repository's own file is never passed in: the rounds spend the operator's money.
 */
export function resolveFollowUps(configs: RepoConfigs, scope: string): FollowUpsSettings {
  for (const [layer, config] of candidates(configs, scope, undefined)) {
    const rounds = config?.followUps?.rounds
    if (layer !== 'repository file' && rounds !== undefined) return { rounds, from: layer }
  }
  return { rounds: FOLLOW_UP_ROUNDS.default, from: null }
}
