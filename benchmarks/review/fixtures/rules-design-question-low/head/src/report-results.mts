import type { Pool } from 'pg'

export async function saveReportResults(
  pool: Pool,
  reportId: string,
  values: string[],
): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM report_result_rows WHERE report_id = $1', [reportId])
    for (const [ordinal, value] of values.entries()) {
      await client.query(
        'INSERT INTO report_result_rows (report_id, ordinal, value) VALUES ($1, $2, $3)',
        [reportId, ordinal, value],
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function loadReportResults(pool: Pool, reportId: string): Promise<string[]> {
  const { rows } = await pool.query(
    'SELECT value FROM report_result_rows WHERE report_id = $1 ORDER BY ordinal',
    [reportId],
  )
  return rows.map((row) => row.value)
}
