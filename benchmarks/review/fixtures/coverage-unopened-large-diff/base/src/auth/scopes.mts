import { logger } from '../logger.mts'

export type Scope = `${string}:${'read' | 'write' | 'admin'}`

const IMPLIES: Record<string, string[]> = { admin: ['write', 'read'], write: ['read'], read: [] }

export function parseScopes(raw: string): Scope[] {
  const scopes = raw
    .split(/\s+/u)
    .filter((part) => /^[a-z-]+:(read|write|admin)$/u.test(part)) as Scope[]
  if (scopes.length === 0 && raw.trim() !== '') logger.warn('no valid scopes', { raw: raw.length })
  return [...new Set(scopes)]
}

/** True when `granted` contains `needed`, or a stronger level on the same resource. */
export function allows(granted: readonly Scope[], needed: Scope): boolean {
  const [resource, level] = needed.split(':') as [string, string]
  return granted.some((scope) => {
    const [have, haveLevel] = scope.split(':') as [string, string]
    return (
      have === resource && (haveLevel === level || IMPLIES[haveLevel]?.includes(level) === true)
    )
  })
}

export function missingScopes(granted: readonly Scope[], needed: readonly Scope[]): Scope[] {
  const missing = needed.filter((scope) => !allows(granted, scope))
  if (missing.length > 0) logger.debug('scopes missing', { missing })
  return missing
}
