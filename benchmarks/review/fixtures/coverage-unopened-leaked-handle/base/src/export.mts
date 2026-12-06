import { writeFileSync } from 'node:fs'

import { toCsvLine } from './csv.mts'
import type { Row } from './types.mts'

/** Writes `rows` to `path` as CSV and returns how many it wrote. */
export function exportCsv(path: string, rows: Iterable<Row>): number {
  const lines = [...rows].map(toCsvLine)
  writeFileSync(path, `${lines.join('\n')}\n`)
  return lines.length
}
