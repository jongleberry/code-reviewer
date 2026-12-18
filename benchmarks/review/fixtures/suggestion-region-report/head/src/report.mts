import type { Order } from './order.mts'

export function byRegion(orders: Order[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const order of orders) {
    const region = order.region ?? 'unknown'
    totals.set(region, (totals.get(region) ?? 0) + order.amountCents)
  }
  return totals
}
