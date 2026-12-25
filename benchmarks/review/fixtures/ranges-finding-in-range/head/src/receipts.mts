import { formatCents } from './money.mts'
import type { Order } from './order.mts'

export function receiptLines(order: Order): string[] {
  return [
    `Order ${order.id}`,
    `Shipping $${(order.shippingCents / 100).toFixed(2)}`,
    `Total ${formatCents(order.totalCents)}`,
  ]
}
