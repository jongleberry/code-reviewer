/**
 * Changed files no pillar opened and no coverage subagent covered. Derived in code from the files
 * each pillar's transcript shows it read, never from what a model says it covered; absent from a
 * review when every file was reviewed or when the harness records no reads (so it cannot be known).
 */
export type Unreviewed = { count: number; total: number }

/** The `unreviewed` of a `review.json`: counts that make sense, or absent. */
export function parseUnreviewed(raw: unknown): { unreviewed?: Unreviewed } {
  const value = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const { count, total } = value
  return typeof count === 'number' &&
    typeof total === 'number' &&
    Number.isInteger(count) &&
    Number.isInteger(total) &&
    count > 0 &&
    total >= count
    ? { unreviewed: { count, total } }
    : {}
}
