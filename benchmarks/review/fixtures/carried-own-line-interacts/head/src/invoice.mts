import { toCents } from './money.mts'
import type { Order } from './order.mts'

export function chargeAmount(order: Order): number {
  return toCents(order.totalCents)
}
