import { dedupeKey } from './keys.mts'

export type Message = { to: string; subject: string; body: string }

const seen = new Set<string>()
export const outbox: Message[] = []

/** Adds a message to the outbox unless the same mail was already queued; false for a duplicate. */
export function enqueue(message: Message): boolean {
  const key = dedupeKey(message)
  if (seen.has(key)) return false
  seen.add(key)
  outbox.push(message)
  return true
}
