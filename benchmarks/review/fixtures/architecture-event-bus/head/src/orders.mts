import { publish } from './bus.mts'

export type Order = { id: string; customerId: string; totalCents: number }

export function placeOrder(order: Order): void {
  publish('order.placed', order)
}
