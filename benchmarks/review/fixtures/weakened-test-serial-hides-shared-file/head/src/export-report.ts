import { readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type Upload = (file: Buffer) => Promise<void>

/** Writes the rows to a file and uploads it. The server calls this for each export a customer asks for. */
export async function exportReport(rows: readonly string[][], upload: Upload): Promise<void> {
  const path = join(tmpdir(), 'report.csv')
  await writeFile(path, rows.map((row) => `${row.join(',')}\n`).join(''))
  await upload(await readFile(path))
}
