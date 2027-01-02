import type { Db } from './db.ts'

const MAX_DEPTH = 12

/** The folders under one folder, for GET /folders/:id/tree, nearest levels first. */
export async function listSubtree(db: Db, folderId: string, limit: number): Promise<string[]> {
  return readLevel(db, [folderId], limit, 1)
}

/** Each level needs the ids the level above returned. */
async function readLevel(
  db: Db,
  parentIds: string[],
  remaining: number,
  depth: number,
): Promise<string[]> {
  if (parentIds.length === 0 || remaining === 0 || depth > MAX_DEPTH) return []
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM folders WHERE parent_id = ANY($1::uuid[]) ORDER BY id LIMIT $2`,
    [parentIds, remaining],
  )
  const ids = rows.map((row) => row.id)
  return [...ids, ...(await readLevel(db, ids, remaining - ids.length, depth + 1))]
}
