import { page } from './paging.mts'

/** Lists orders; `limit` comes from the query string and defaults to twenty. */
export function listOrders(query: { limit?: string; cursor?: string }) {
  return page('orders', query.cursor, Number(query.limit ?? 20))
}
