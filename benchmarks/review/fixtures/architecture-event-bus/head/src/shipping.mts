import { subscribe } from './bus.mts'
import type { Order } from './orders.mts'

export function scheduleShipment(orderId: string): void {
  console.log(`ship ${orderId}`)
}

subscribe('order.placed', (payload) => {
  scheduleShipment((payload as Order).id)
})
