import type { Order } from './order.mts'

type Row = { id: string; amount_cents: number; region_code: string }

export function toOrder(row: Row): Order {
  return { id: row.id, amountCents: row.amount_cents }
}
