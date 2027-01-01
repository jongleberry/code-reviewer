import { open, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const RECORDS_PER_FILE = 4_000

/** Appends each record on its own line and syncs it to disk before the next, so a crash loses none. */
export async function writeJournal(dir: string, records: readonly string[]): Promise<void> {
  for (let start = 0; start < records.length; start += RECORDS_PER_FILE) {
    const name = `${String(start / RECORDS_PER_FILE).padStart(6, '0')}.log`
    const file = await open(join(dir, name), 'a')
    try {
      for (const record of records.slice(start, start + RECORDS_PER_FILE)) {
        await file.write(`${JSON.stringify(record)}\n`)
        await file.sync()
      }
    } finally {
      await file.close()
    }
  }
}

/** Every record in the order it was written. */
export async function readJournal(dir: string): Promise<string[]> {
  const records: string[] = []
  for (const name of (await readdir(dir)).sort()) {
    const lines = (await readFile(join(dir, name), 'utf8')).split('\n')
    for (const line of lines) if (line !== '') records.push(JSON.parse(line))
  }
  return records
}
