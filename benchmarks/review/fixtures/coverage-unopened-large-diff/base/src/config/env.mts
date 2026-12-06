import { logger } from '../logger.mts'

export type Env = Record<string, string | undefined>

export function requireString(env: Env, name: string): string {
  const value = env[name]
  if (value === undefined || value === '') {
    logger.error('missing environment variable', { name })
    throw new Error(`${name} is required`)
  }
  return value
}

export function optionalInt(env: Env, name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const parsed = Number(raw)
  if (!Number.isInteger(parsed)) {
    logger.warn('not an integer, using the default', { name, raw })
    return fallback
  }
  return parsed
}

export function flag(env: Env, name: string): boolean {
  return ['1', 'true', 'yes', 'on'].includes((env[name] ?? '').toLowerCase())
}

export function listOf(env: Env, name: string): string[] {
  return (env[name] ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
}
