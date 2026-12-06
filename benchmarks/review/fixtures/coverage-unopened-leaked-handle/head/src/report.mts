import { exportCsv } from './export.mts'
import type { Report, Row } from './types.mts'

export async function buildReport(rows: Iterable<Row>, path: string): Promise<Report> {
  const count = await exportCsv(path, rows)
  return { path, count }
}
