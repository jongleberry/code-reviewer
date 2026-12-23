import { applyDiscount } from './discount.mts'

export type Item = { sku: string; priceCents: number }

export function totalCents(items: Item[], percent = 0): number {
  return items.reduce((sum, item) => sum + applyDiscount(item.priceCents, percent), 0)
}

/** The average item price in dollars, or 0 when there are no items. */
export function averageCents(items: Item[]): number {
  if (items.length === 0) return 0
  return Math.round(totalCents(items) / items.length)
}
