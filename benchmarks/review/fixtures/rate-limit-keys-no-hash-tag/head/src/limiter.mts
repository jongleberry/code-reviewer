import { readFileSync } from 'node:fs'
import type Redis from 'iovalkey'

const SCRIPT = readFileSync(new URL('./limiter.lua', import.meta.url), 'utf8')

const PER_MINUTE = 5
const PER_DAY = 50
const MINUTE_MS = 60_000
const DAY_MS = 86_400_000

export type Verdict = { admitted: true } | { admitted: false; retryAfterSeconds: number }

/** Admits one invite from `userId` if both its minute and day windows have room, and charges both. */
export async function admitInvite(redis: Redis, userId: string): Promise<Verdict> {
  const keys = [`rl:invites:user:${userId}:min`, `rl:invites:user:${userId}:day`]
  const [admitted, ttlMs] = (await redis.eval(
    SCRIPT,
    keys.length,
    ...keys,
    PER_MINUTE,
    PER_DAY,
    MINUTE_MS,
    DAY_MS,
  )) as [number, number]
  return admitted === 1
    ? { admitted: true }
    : { admitted: false, retryAfterSeconds: Math.ceil(ttlMs / 1000) }
}
