import type { Db } from './db.ts'

const BATCH = 1_000
const MAX_BATCHES = 500

/**
 * Deletes the sessions that expired before `cutoff`. Runs nightly. Each batch is its own statement
 * and commits by itself, so no batch holds its row locks while the next one runs. What is left after
 * the last batch waits for the next night.
 */
export async function purgeSessions(db: Db, cutoff: Date): Promise<number> {
  let deleted = 0
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const { rows } = await db.query<{ id: string }>(
      `DELETE FROM sessions WHERE id IN (
         SELECT id FROM sessions WHERE expires_at < $1 ORDER BY expires_at, id LIMIT $2
       ) RETURNING id`,
      [cutoff, BATCH],
    )
    deleted += rows.length
    if (rows.length < BATCH) break
  }
  return deleted
}
