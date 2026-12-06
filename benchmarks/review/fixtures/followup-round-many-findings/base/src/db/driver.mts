/** Runs one statement against the database and returns the number of rows it touched. */
export async function run(sql: string, params: readonly unknown[]): Promise<number> {
  const response = await fetch(process.env.DB_URL ?? 'http://localhost:5400/sql', {
    method: 'POST',
    body: JSON.stringify({ sql, params }),
  })
  const body = (await response.json()) as { rows: number }
  return body.rows
}
