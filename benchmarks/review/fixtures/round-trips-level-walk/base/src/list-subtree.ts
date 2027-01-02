import type { Db } from './db.ts'

/** The folders under one folder, for GET /folders/:id/tree. */
export async function listSubtree(db: Db, folderId: string, limit: number): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `WITH RECURSIVE subtree AS (
       SELECT id FROM folders WHERE parent_id = $1
       UNION ALL
       SELECT child.id FROM folders child JOIN subtree parent ON child.parent_id = parent.id
     )
     SELECT id FROM subtree ORDER BY id LIMIT $2`,
    [folderId, limit],
  )
  return rows.map((row) => row.id)
}
