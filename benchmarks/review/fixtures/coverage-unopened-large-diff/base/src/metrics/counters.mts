import { logger } from '../logger.mts'

type Labels = Record<string, string>

const keyOf = (name: string, labels: Labels): string =>
  `${name}{${Object.entries(labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, value]) => `${label}="${value}"`)
    .join(',')}}`

/** Counters keyed by name and labels, rendered in the text exposition format. */
export class Counters {
  private readonly values = new Map<string, number>()

  increment(name: string, labels: Labels = {}, by = 1): void {
    if (!/^[a-z_][a-z0-9_]*$/u.test(name)) {
      logger.warn('invalid metric name', { name })
      return
    }
    const key = keyOf(name, labels)
    this.values.set(key, (this.values.get(key) ?? 0) + by)
  }

  value(name: string, labels: Labels = {}): number {
    return this.values.get(keyOf(name, labels)) ?? 0
  }

  render(): string {
    return [...this.values.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key} ${value}`)
      .join('\n')
  }

  reset(): void {
    this.values.clear()
  }
}
