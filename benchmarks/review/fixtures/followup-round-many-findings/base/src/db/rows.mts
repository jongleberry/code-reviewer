import { run } from './driver.mts'
import { TABLES } from './tables.mts'

/** Deletes every row created before `cutoff` (epoch ms) and returns how many went. */
export async function deleteBefore(cutoff: number): Promise<number> {
  let removed = 0
  for (const table of TABLES) {
    removed += await run(`DELETE FROM ${table} WHERE created_at < ?`, [cutoff])
  }
  return removed
}

/** Counts the rows of one table. */
export function countRows(table: string): Promise<number> {
  return run(`SELECT COUNT(*) FROM ${table}`, [])
}
