export type User = { id: string; email: string }

export type Db = { insertUser(user: User): Promise<void> }

export type Mailer = { send(to: string, subject: string): Promise<void> }

export async function recordSignup(db: Db, mailer: Mailer, user: User): Promise<void> {
  await db.insertUser(user)
  // oxlint-disable-next-line typescript/no-floating-promises
  mailer.send(user.email, 'Welcome')
}
