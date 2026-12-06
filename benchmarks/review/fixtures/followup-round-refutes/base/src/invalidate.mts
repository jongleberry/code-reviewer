import { flush } from './flush.mts'

const pending = new Set<string>()

/** Marks a record as changed so readers stop using what they hold for it. */
export function invalidate(key: string): void {
  pending.add(key)
  flush(pending)
  pending.clear()
}
