import { logger } from '../logger.mts'
import type { Zone } from './zones.mts'

export type RateCard = Record<Zone, { baseCents: number; perKgCents: number }>

export const CARD: RateCard = {
  domestic: { baseCents: 495, perKgCents: 120 },
  near: { baseCents: 1295, perKgCents: 260 },
  far: { baseCents: 2495, perKgCents: 540 },
}

/** Billable weight rounds up to the next half kilogram. */
export function billableKg(weightKg: number): number {
  return Math.ceil(weightKg * 2) / 2
}

export function quoteCents(zone: Zone, weightKg: number, card: RateCard = CARD): number {
  if (weightKg <= 0) {
    logger.warn('shipment has no weight', { zone })
    return card[zone].baseCents
  }
  const rate = card[zone]
  return rate.baseCents + Math.round(billableKg(weightKg) * rate.perKgCents)
}

export function freeShippingGap(subtotalCents: number, thresholdCents: number): number {
  return Math.max(0, thresholdCents - subtotalCents)
}

export function cheapest(quotes: ReadonlyArray<{ carrier: string; cents: number }>) {
  return quotes.reduce<{ carrier: string; cents: number } | undefined>(
    (best, quote) => (best === undefined || quote.cents < best.cents ? quote : best),
    undefined,
  )
}
