import { applyDiscount, applyRebate } from './discount.mts'

export type Item = { sku: string; priceCents: number }

export function totalCents(items: Item[], percent = 0, rebatePercent = 0): number {
  return items.reduce(
    (sum, item) => sum + applyRebate(applyDiscount(item.priceCents, percent), rebatePercent),
    0,
  )
}
