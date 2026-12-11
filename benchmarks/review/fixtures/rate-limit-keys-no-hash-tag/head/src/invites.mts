import { redis } from './redis.mts'
import { admitInvite } from './limiter.mts'

export type Invite = { from: string; email: string }

export class RateLimited extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('rate_limited')
  }
}

/** Queues an invite email for `email`, sent by the signed-in user `userId`. */
export async function sendInvite(userId: string, email: string): Promise<Invite> {
  const verdict = await admitInvite(redis, userId)
  if (!verdict.admitted) throw new RateLimited(verdict.retryAfterSeconds)
  await redis.rpush('invites:outbox', JSON.stringify({ from: userId, email }))
  return { from: userId, email }
}
