import { isRecord } from './settings-parse.mts'

// One release of compatibility for machine and repository files. Remove with #433.
export function removeSecuritySettings(
  raw: Record<string, unknown>,
  file: string,
  repositoryFile: boolean,
): string[] {
  const removed: string[] = []
  const pillars = raw.pillars
  if (isRecord(pillars)) {
    for (const key of ['disabled', 'enabled', 'extra']) {
      const entries = pillars[key]
      if (!Array.isArray(entries)) continue
      const keep = entries.filter((entry) =>
        key === 'extra' ? !(isRecord(entry) && entry.name === 'security') : entry !== 'security',
      )
      if (entries.length === keep.length) continue
      removed.push(`${file} pillars.${key}: security`)
      if (keep.length || key === 'disabled') pillars[key] = keep
      else delete pillars[key]
    }
  }
  const models = raw.models
  if (isRecord(models) && isRecord(models.steps) && 'pillar.security' in models.steps) {
    removed.push(`${file} models.steps["pillar.security"]`)
    delete models.steps['pillar.security']
    if (!Object.keys(models.steps).length) delete models.steps
    if (repositoryFile && !Object.keys(models).length) delete raw.models
  }
  if (isRecord(raw.plan) && 'securityPaths' in raw.plan) {
    removed.push(`${file} plan.securityPaths`)
    delete raw.plan.securityPaths
  }
  return removed
}
