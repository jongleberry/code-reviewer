import { onInvalidate } from './subscribers.mts'

export const TTL_MS = 5 * 60 * 1000

export type Entry = { value: unknown; expires: number }

/** Values read through `get`, by key. */
export const entries = new Map<string, Entry>()

onInvalidate((key) => {
  entries.delete(key)
})
