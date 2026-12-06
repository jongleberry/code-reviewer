import { deleteBefore } from '../db/rows.mts'

const DAY_MS = 24 * 60 * 60 * 1000

/** Removes event rows older than the retention window (`RETENTION_DAYS`, 30 by default). */
export function purgeExpired(now: number = Date.now()): Promise<number> {
  const days = Number(process.env.RETENTION_DAYS ?? 30)
  return deleteBefore(now - days * DAY_MS)
}
