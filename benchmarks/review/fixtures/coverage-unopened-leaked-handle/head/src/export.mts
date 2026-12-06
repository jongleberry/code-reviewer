import { once } from 'node:events'
import { createWriteStream } from 'node:fs'

import { toCsvLine } from './csv.mts'
import type { Row } from './types.mts'

/** Writes `rows` to `path` as CSV, one row at a time, and returns how many it wrote. */
export async function exportCsv(path: string, rows: Iterable<Row>): Promise<number> {
  const out = createWriteStream(path)
  let written = 0
  for (const row of rows) {
    const line = toCsvLine(row)
    if (!out.write(`${line}\n`)) await once(out, 'drain')
    written += 1
  }
  out.end()
  await once(out, 'finish')
  return written
}
