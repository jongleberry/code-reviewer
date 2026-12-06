import { entries, TTL_MS } from './store.mts'

/** Reads a record through the loader, keeping it for five minutes. */
export async function get<T>(key: string, load: (key: string) => Promise<T>): Promise<T> {
  const hit = entries.get(key)
  if (hit !== undefined && hit.expires > Date.now()) return hit.value as T
  const value = await load(key)
  entries.set(key, { value, expires: Date.now() + TTL_MS })
  return value
}
