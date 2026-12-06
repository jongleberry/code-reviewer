import { fetchRows } from '../db/page.mts'
import { clampLimit } from './limits.mts'

/** One page of a table, after `cursor`. */
export function page(table: string, cursor: string | undefined, limit: number) {
  const size = clampLimit(limit)
  return fetchRows(table, cursor ?? '', size)
}
