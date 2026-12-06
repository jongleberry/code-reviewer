import { logger } from '../logger.mts'

export type Zone = 'domestic' | 'near' | 'far'

const NEAR = new Set(['CA', 'MX'])
const DOMESTIC = new Set(['US'])

export function zoneFor(country: string): Zone {
  const code = country.trim().toUpperCase()
  if (DOMESTIC.has(code)) return 'domestic'
  if (NEAR.has(code)) return 'near'
  return 'far'
}

export function normalizePostcode(country: string, postcode: string): string | undefined {
  const compact = postcode.replace(/\s+/gu, '').toUpperCase()
  const ok =
    country === 'US'
      ? /^\d{5}(-?\d{4})?$/u.test(compact)
      : country === 'CA'
        ? /^[A-Z]\d[A-Z]\d[A-Z]\d$/u.test(compact)
        : compact !== ''
  if (!ok) {
    logger.info('postcode did not match the country format', { country })
    return undefined
  }
  return compact
}

export function transitDays(zone: Zone): { min: number; max: number } {
  return zone === 'domestic'
    ? { min: 2, max: 5 }
    : zone === 'near'
      ? { min: 4, max: 9 }
      : { min: 8, max: 20 }
}

export function groupByZone<T extends { country: string }>(items: readonly T[]): Record<Zone, T[]> {
  const groups: Record<Zone, T[]> = { domestic: [], near: [], far: [] }
  for (const item of items) groups[zoneFor(item.country)].push(item)
  return groups
}
