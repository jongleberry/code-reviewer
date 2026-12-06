import { logger } from '../logger.mts'

/** Remembers the last `limit` event ids so a redelivered event is handled once. */
export class Dedupe {
  private readonly seen = new Set<string>()

  constructor(private readonly limit = 1000) {}

  /** True the first time an id is offered, false for a repeat. */
  firstTime(id: string): boolean {
    if (this.seen.has(id)) {
      logger.debug('duplicate event', { id })
      return false
    }
    this.seen.add(id)
    if (this.seen.size > this.limit) {
      const oldest = this.seen.values().next().value as string
      this.seen.delete(oldest)
    }
    return true
  }

  forget(id: string): void {
    this.seen.delete(id)
  }

  get size(): number {
    return this.seen.size
  }
}

export async function once<T>(
  dedupe: Dedupe,
  id: string,
  work: () => Promise<T>,
): Promise<T | undefined> {
  if (!dedupe.firstTime(id)) return undefined
  try {
    return await work()
  } catch (error) {
    dedupe.forget(id)
    throw error
  }
}
