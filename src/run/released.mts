import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { HoldRule } from '../review/rules/run-parse.mts'
import { asNumber, readJson } from '../tracker/json.mts'
import { foldRows, readRows } from '../tracker/store.mts'
import type { TrackerIo } from '../tracker/types.mts'

/**
 * The rules a release carries to later heads. `unclear-intent`, `flagged` and `partial-failure`
 * describe one run's content (a new question, flag or failure is new), so they are never carried.
 */
export const CARRIED_RULES = [
  'large-change',
  'risky-change',
  'not-app-identity',
  'text-too-long',
] as const satisfies readonly HoldRule[]

export type CarriedRule = (typeof CARRIED_RULES)[number]

/** The run that was held and then posted by a person: its head and the size it was held at. */
export type Release = { head: string; files: number; lines: number }

export type Released = Partial<Record<CarriedRule, Release>>

/** Written beside `review.json` when a run holds, so a later `post` of that run is a release. */
export const HELD_FILE = 'held.json'

/** What `held.json` holds: the rules the run held for and the size of its change. */
export type HeldRecord = { rules: string[]; files: number; lines: number }

/**
 * Empties and recreates a run directory for a new run, keeping `held.json`: a `--force` re-run of
 * a head whose hold a person released must not erase the record that release depends on.
 */
export function resetRunDir(out: string): void {
  const file = join(out, HELD_FILE)
  const kept = existsSync(file) ? readFileSync(file) : undefined
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  if (kept !== undefined) writeFileSync(file, kept)
}

/**
 * The rules this machine's earlier held runs of the pull request had released: a run whose
 * `held.json` this machine wrote and whose review a person then posted. Only the machine's own
 * tracker and run directory count; a pull request's text and labels cannot make one. The latest
 * release of each rule wins.
 */
export function readReleased(io: TrackerIo, repo: string, pr: number): Released {
  const released: Released = {}
  const at: Partial<Record<CarriedRule, string>> = {}
  for (const row of foldRows(readRows(io).rows)) {
    if (row.pr !== pr || row.repo.toLowerCase() !== repo.toLowerCase()) continue
    if (row.state !== 'posted' || row.runDir === null || row.postedAt === null) continue
    const held = readJson((path) => io.read(path), join(row.runDir, HELD_FILE))
    const rules = Array.isArray(held.rules) ? held.rules : []
    const files = asNumber(held.files)
    const lines = asNumber(held.lines)
    if (files === null || lines === null) continue
    for (const rule of CARRIED_RULES) {
      if (!rules.includes(rule) || (at[rule] ?? '') > row.postedAt) continue
      at[rule] = row.postedAt
      released[rule] = { head: row.head, files, lines }
    }
  }
  return released
}
