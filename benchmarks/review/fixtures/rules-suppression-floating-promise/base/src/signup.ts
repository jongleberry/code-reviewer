export type User = { id: string; email: string }

export type Db = { insertUser(user: User): Promise<void> }

export async function recordSignup(db: Db, user: User): Promise<void> {
  await db.insertUser(user)
}
