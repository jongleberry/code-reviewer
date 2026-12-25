import { formatCents } from './money.mts'
import type { Order } from './order.mts'

export function receiptLines(order: Order): string[] {
  return [
    `Order ${order.id}`,
    `Shipping ${formatCents(order.shippingCents)}`,
    `Total ${formatCents(order.totalCents)}`,
  ]
}
