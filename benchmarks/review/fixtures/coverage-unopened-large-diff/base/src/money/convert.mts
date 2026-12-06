import { logger } from '../logger.mts'

export type Rates = { base: string; rates: Record<string, number>; asOf: string }

export function convertCents(cents: number, from: string, to: string, table: Rates): number {
  if (from === to) return cents
  const fromRate = from === table.base ? 1 : table.rates[from]
  const toRate = to === table.base ? 1 : table.rates[to]
  if (fromRate === undefined || toRate === undefined) {
    logger.error('no exchange rate', { from, to, asOf: table.asOf })
    throw new Error(`no rate to convert ${from} to ${to}`)
  }
  return Math.round((cents / fromRate) * toRate)
}

export function isStale(table: Rates, now: Date, maxAgeHours = 24): boolean {
  return now.getTime() - Date.parse(table.asOf) > maxAgeHours * 3_600_000
}

export function supported(table: Rates): string[] {
  return [table.base, ...Object.keys(table.rates)].sort()
}

export function inverse(table: Rates, currency: string): number | undefined {
  const rate = table.rates[currency]
  return rate === undefined || rate === 0 ? undefined : 1 / rate
}
