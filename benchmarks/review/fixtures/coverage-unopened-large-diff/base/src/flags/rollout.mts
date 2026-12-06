import { createHash } from 'node:crypto'

import { logger } from '../logger.mts'

export type Flag = { name: string; percent: number; allow?: string[] }

/** A stable bucket from 0 to 99 for a user and flag, so a rollout never flips between requests. */
export function bucket(flag: string, userId: string): number {
  const digest = createHash('sha256').update(`${flag}:${userId}`).digest()
  return digest.readUInt32BE(0) % 100
}

export function isEnabled(flag: Flag, userId: string): boolean {
  if (flag.allow?.includes(userId) === true) return true
  if (flag.percent <= 0) return false
  if (flag.percent >= 100) return true
  const enabled = bucket(flag.name, userId) < flag.percent
  logger.debug('flag evaluated', { flag: flag.name, enabled })
  return enabled
}

export function enabledFlags(flags: readonly Flag[], userId: string): string[] {
  return flags.filter((flag) => isEnabled(flag, userId)).map((flag) => flag.name)
}

export function validate(flag: Flag): string[] {
  const problems: string[] = []
  if (!/^[a-z][a-z0-9-]*$/u.test(flag.name))
    problems.push('name must be lowercase words joined by hyphens')
  if (!Number.isInteger(flag.percent) || flag.percent < 0 || flag.percent > 100)
    problems.push('percent must be an integer from 0 to 100')
  return problems
}
