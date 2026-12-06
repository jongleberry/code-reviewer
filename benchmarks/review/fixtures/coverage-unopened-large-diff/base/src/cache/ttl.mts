import { logger } from '../logger.mts'

type Entry<T> = { value: T; expiresAt: number }

/** A map whose entries disappear `ttlMs` after they were set. */
export class TtlCache<T> {
  private readonly entries = new Map<string, Entry<T>>()

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  set(key: string, value: T): void {
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs })
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key)
    if (entry === undefined) return undefined
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key)
      return undefined
    }
    return entry.value
  }

  /** Removes every expired entry and returns how many went. */
  sweep(): number {
    const now = this.now()
    let removed = 0
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key)
        removed += 1
      }
    }
    if (removed > 0) logger.debug('cache swept', { removed, left: this.entries.size })
    return removed
  }

  get size(): number {
    return this.entries.size
  }
}
