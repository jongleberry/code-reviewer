import { onInvalidate } from './subscribers.mts'

/** Which keys carry a tag, for tag-wide reads elsewhere in the service. */
export const byTag = new Map<string, Set<string>>()

export function tag(key: string, name: string): void {
  const keys = byTag.get(name) ?? new Set<string>()
  keys.add(key)
  byTag.set(name, keys)
}

onInvalidate((key) => {
  for (const keys of byTag.values()) keys.delete(key)
})
