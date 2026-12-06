import { run } from './driver.mts'

/** Reads `size` rows of `table` that come after `cursor`. */
export function fetchRows(table: string, cursor: string, size: number): Promise<number> {
  return run(`SELECT * FROM ${table} WHERE id > ? ORDER BY id LIMIT ?`, [cursor, size])
}
