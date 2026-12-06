import { chargeCustomer } from './billing.mts'
import { scheduleShipment } from './shipping.mts'

export type Order = { id: string; customerId: string; totalCents: number }

export function placeOrder(order: Order): void {
  chargeCustomer(order.customerId, order.totalCents)
  scheduleShipment(order.id)
}
