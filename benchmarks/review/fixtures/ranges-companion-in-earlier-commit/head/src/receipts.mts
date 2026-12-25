import { formatCents } from './money.mts'
import type { Order } from './order.mts'

export function receiptLines(order: Order): string[] {
  const { shippingCents } = order
  return [
    `Order ${order.id}`,
    ...(shippingCents === null ? [] : [`Shipping ${formatCents(shippingCents)}`]),
    `Total ${formatCents(order.totalCents)}`,
  ]
}
