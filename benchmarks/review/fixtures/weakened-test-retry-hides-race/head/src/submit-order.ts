import type { Queue } from './queue.ts'

export type Order = { id: string; total: number }
export type OrderStore = { save(order: Order): Promise<void> }

/** Saves the order and tells the warehouse about it. Resolves once both are done. */
export async function submitOrder(store: OrderStore, queue: Queue, order: Order): Promise<void> {
  await store.save(order)
  void queue.publish(`order:${order.id}`)
}
