import { buildReport } from './report.mts'
import { summaryLine } from './messages.mts'
import type { Row } from './types.mts'

export async function report(
  rows: Iterable<Row>,
  path: string,
  write: (text: string) => void,
): Promise<void> {
  write(summaryLine(await buildReport(rows, path)))
}
