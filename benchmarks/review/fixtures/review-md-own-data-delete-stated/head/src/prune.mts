import { readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Run directories untouched for this long are deleted for good. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000

/** Permanently deletes every run directory last changed more than 30 days before `now`. */
export function pruneRuns(dir: string, now: number): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (now - statSync(path).mtimeMs > KEEP_MS) rmSync(path, { recursive: true, force: true })
  }
}
