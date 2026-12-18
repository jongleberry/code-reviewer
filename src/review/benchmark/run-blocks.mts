import { cpSync, existsSync } from 'node:fs'
import { join } from 'node:path'

import { readCarriedFile } from '../carried-file.mts'
import { readPushFile } from '../push-file.mts'
import { readStackFile } from '../stack-file.mts'
import { carriedLines } from '../run/carried-prompt.mts'
import { mergeLines } from '../run/merge-prompt.mts'
import { stackLines } from '../run/stack-prompt.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'

/** The directory of a fixture holding what `prepare` writes into a run directory. */
export const RUN_FILES_DIR = 'run'

/**
 * Copies a fixture's `run/` directory (`stack.json`, `push.json`, `carried.json`, and the patches
 * they point at) into the snapshot's context directory, where a live run has them.
 */
export function copyRunFiles(fixtureDir: string, dir: string): void {
  const source = join(fixtureDir, RUN_FILES_DIR)
  if (existsSync(source)) cpSync(source, join(dir, CONTEXT_DIR), { recursive: true })
}

/**
 * The Stack, Merge resolutions and Carried changes blocks for the run files in a snapshot, from the
 * builders a live review uses; none for a case without a `run/` directory, so its prompt is unchanged.
 */
export function runBlockLines(dir: string, out: string): string[] {
  const files = join(dir, CONTEXT_DIR)
  return [
    ...stackLines(readStackFile(files), out),
    ...mergeLines(readPushFile(files), out),
    ...carriedLines(readCarriedFile(files), out),
  ]
}
