import { exportCsv } from './export.mts'
import type { Report, Row } from './types.mts'

export function buildReport(rows: Iterable<Row>, path: string): Report {
  const count = exportCsv(path, rows)
  return { path, count }
}
