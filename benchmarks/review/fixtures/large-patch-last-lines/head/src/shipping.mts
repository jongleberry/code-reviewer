import { zoneRateBps } from './zones.mts'

/** What a parcel costs to ship to a delivery zone, in cents. */
export function shippingCents(weightGrams: number, zone: string): number {
  const cents = 500 + Math.ceil(weightGrams / 1000) * 120
  return cents + Math.round((cents * zoneRateBps(zone)) / 10_000)
}
