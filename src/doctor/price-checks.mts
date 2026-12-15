import { resolveModels } from '../review/models-settings.mts'
import type { Check, Context } from './types.mts'

export function priceChecks({ io, flags }: Context): Check[] {
  const configs = io.configs()
  const scope = flags.repo ?? flags.owner
  const scopes = scope ? [scope] : [...configs.byOwner.keys(), ...configs.byRepo.keys()]
  const missing = new Set<string>()
  for (const key of scopes) {
    const { plan } = resolveModels(configs, key)
    const candidates = [...Object.values(plan.tiers).flat(), ...Object.values(plan.steps).flat()]
    for (const candidate of candidates) {
      if (typeof candidate === 'string' || !['codex', 'agy'].includes(candidate.harness)) continue
      if (!Object.hasOwn(plan.prices ?? {}, candidate.model)) missing.add(candidate.model)
    }
  }
  return [...missing].map((model) => ({
    name: 'model-prices',
    status: 'warn',
    detail: `Unknown API-equivalent cost for ${model}`,
    fix: `Set models.prices.${model} in the machine config`,
  }))
}
