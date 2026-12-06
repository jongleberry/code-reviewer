const TTL_MS = 5 * 60 * 1000

const entries = new Map<string, { value: unknown; expires: number }>()

/** Reads a record through the loader, keeping it for five minutes. */
export async function get<T>(key: string, load: (key: string) => Promise<T>): Promise<T> {
  const hit = entries.get(key)
  if (hit.expires > Date.now()) return hit.value as T
  const value = await load(key)
  entries.set(key, { value, expires: Date.now() + TTL_MS })
  return value
}
