import { normalizeAddress } from '../util/address.mts'
import type { Message } from './queue.mts'

/** Two messages with the same key are the same mail. */
export function dedupeKey(message: Message): string {
  return `${normalizeAddress(message.to)}|${message.subject}`
}
