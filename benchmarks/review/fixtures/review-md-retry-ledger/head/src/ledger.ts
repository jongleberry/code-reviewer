export type Entry = { account: string; cents: number }

const entries: Entry[] = []

/** Appends one entry. Throws when the store is briefly unavailable. */
export async function append(entry: Entry): Promise<void> {
  if (Math.random() < 0.01) throw new Error('store unavailable')
  entries.push(entry)
}
