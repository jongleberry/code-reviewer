import { deleteBefore } from '../db/rows.mts'

const DAY_MS = 24 * 60 * 60 * 1000

/** Removes event rows older than 30 days. */
export function purgeExpired(now: number = Date.now()): Promise<number> {
  return deleteBefore(now - 30 * DAY_MS)
}
