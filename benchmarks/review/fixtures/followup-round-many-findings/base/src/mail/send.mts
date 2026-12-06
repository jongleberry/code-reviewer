import type { User } from '../users/types.mts'
import { enqueue } from './queue.mts'

/** Queues a welcome email for a user. */
export function sendWelcome(user: User): boolean {
  return enqueue({
    to: user.email.trim().toLowerCase(),
    subject: 'Welcome',
    body: `Hi ${user.name}`,
  })
}
