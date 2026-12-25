import type { Order } from '../order.mts'

export type OrderResponse = {
  id: string
  status: 'open' | 'shipped'
  totalCents: number
  /** Null when the order was placed before shipping was stored. */
  shippingCents: number | null
}

export function orderResponse(order: Order): OrderResponse {
  return {
    id: order.id,
    status: order.status,
    totalCents: order.totalCents,
    shippingCents: order.shippingCents,
  }
}
