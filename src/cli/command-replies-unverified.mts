import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { AuthorReply } from '../review/replies/thread-read.mts'
import type { ReviewDeps } from './deps.mts'
import { message } from './command-replies-write.mts'

/**
 * Threads whose claimed fix could not be checked, each with the replies that were read. Nothing is
 * posted for them, so only this file, in the reviewed head's run directory, keeps the next run from
 * judging the same replies again in place of threads that wait behind the limit.
 */
const FILE = 'replies-unverified.json'

type Unverified = Record<string, AuthorReply[]>

export function readUnverified(deps: ReviewDeps, runDir: string): Unverified {
  try {
    return JSON.parse(deps.readFile(join(runDir, FILE))) as Unverified
  } catch {
    // Missing on the first run; without it the replies are only judged once more.
    return {}
  }
}

/** Adds `threads` to the record, and returns what went wrong for `attention`. */
export function saveUnverified(deps: ReviewDeps, runDir: string, threads: Unverified): string[] {
  if (Object.keys(threads).length === 0) return []
  try {
    mkdirSync(runDir, { recursive: true, mode: 0o700 })
    const next = { ...readUnverified(deps, runDir), ...threads }
    deps.writeFile(join(runDir, FILE), `${JSON.stringify(next, null, 2)}\n`)
    return []
  } catch (error) {
    return [`the claimed fixes that could not be checked were not recorded: ${message(error)}`]
  }
}
