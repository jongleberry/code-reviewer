import { redis } from './redis.mts'

export type Invite = { from: string; email: string }

/** Queues an invite email for `email`, sent by the signed-in user `userId`. */
export async function sendInvite(userId: string, email: string): Promise<Invite> {
  await redis.rpush('invites:outbox', JSON.stringify({ from: userId, email }))
  return { from: userId, email }
}
