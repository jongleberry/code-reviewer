import { replyInThread } from '../review/reply-rest.mts'
import { checkSecrets } from '../review/secrets.mts'
import { resolveThreads as resolveById } from '../review/threads.mts'
import { resolvePull, type PullConfig } from './config.mts'

/**
 * Replies in a review thread, such as one of `findings` with its `threadId`. It posts nothing when
 * the text seems to hold a secret or the login has an unsubmitted review.
 */
export async function replyToThread(
  config: PullConfig,
  threadId: string,
  body: string,
): Promise<void> {
  const { target, gh } = resolvePull(config)
  if (body.trim() === '') throw new Error('A reply needs text.')
  checkSecrets(body)
  await replyInThread(target, gh, threadId, body)
}

/** Resolves review threads, in order, and returns their ids. It throws at the first failure; earlier threads stay resolved. */
export async function resolveThreads(
  config: PullConfig,
  threadIds: readonly string[],
): Promise<string[]> {
  return resolveById(resolvePull(config).gh, threadIds)
}
