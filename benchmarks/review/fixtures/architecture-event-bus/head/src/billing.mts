import { subscribe } from './bus.mts'
import type { Order } from './orders.mts'

export function chargeCustomer(customerId: string, cents: number): void {
  console.log(`charge ${customerId} ${cents}`)
}

subscribe('order.placed', (payload) => {
  const order = payload as Order
  chargeCustomer(order.customerId, order.totalCents)
})
