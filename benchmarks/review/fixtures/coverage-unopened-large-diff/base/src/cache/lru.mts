import { logger } from '../logger.mts'

/** A least-recently-used cache: a Map keeps insertion order, so re-inserting on read moves a key to the end. */
export class LruCache<T> {
  private readonly items = new Map<string, T>()

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1)
      throw new RangeError('capacity must be a positive integer')
  }

  get(key: string): T | undefined {
    const value = this.items.get(key)
    if (value === undefined) return undefined
    this.items.delete(key)
    this.items.set(key, value)
    return value
  }

  set(key: string, value: T): void {
    this.items.delete(key)
    this.items.set(key, value)
    if (this.items.size > this.capacity) {
      const oldest = this.items.keys().next().value as string
      this.items.delete(oldest)
      logger.debug('cache evicted', { key: oldest })
    }
  }

  has(key: string): boolean {
    return this.items.has(key)
  }

  keys(): string[] {
    return [...this.items.keys()]
  }

  get size(): number {
    return this.items.size
  }
}
