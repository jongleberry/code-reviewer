import type { Db } from './db.ts'

/** Deletes the sessions that expired before `cutoff`. Runs nightly. */
export async function purgeSessions(db: Db, cutoff: Date): Promise<void> {
  await db.query('DELETE FROM sessions WHERE expires_at < $1', [cutoff])
}
