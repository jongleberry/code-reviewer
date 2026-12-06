/** The documented ceiling for a page. */
export const MAX_LIMIT = 100

/** A page holds at least one row. */
export function clampLimit(limit: number): number {
  return Math.max(1, Math.floor(limit))
}
