import { page } from './paging.mts'

/** Lists orders, twenty to a page. */
export function listOrders(query: { cursor?: string }) {
  return page('orders', query.cursor, 20)
}
