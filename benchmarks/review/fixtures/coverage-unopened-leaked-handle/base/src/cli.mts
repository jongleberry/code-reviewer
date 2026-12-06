import { buildReport } from './report.mts'
import { summaryLine } from './messages.mts'
import type { Row } from './types.mts'

export function report(rows: Iterable<Row>, path: string, write: (text: string) => void): void {
  write(summaryLine(buildReport(rows, path)))
}
