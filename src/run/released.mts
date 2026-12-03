import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import type { HoldRule } from '../review/rules/run-parse.mts'
import { asNumber, asString, readJson } from '../tracker/json.mts'
import type { TrackerIo } from '../tracker/types.mts'

/**
 * The rules a release carries to later heads. `unclear-intent`, `flagged`, `partial-failure` and
 * `text-too-long` describe one run's content (a new question, flag, failure or long text is new;
 * an automatic post refuses long text anyway), so they are never carried.
 */
export const CARRIED_RULES = [
  'large-change',
  'risky-change',
  'not-app-identity',
] as const satisfies readonly HoldRule[]

export type CarriedRule = (typeof CARRIED_RULES)[number]

/** The run that was held and then posted by a person: its head and the size it was held at. */
export type Release = { head: string; files: number; lines: number }

export type Released = Partial<Record<CarriedRule, Release>>

/** Written beside `review.json` when a run holds; `post` reads it to record a release. */
export const HELD_FILE = 'held.json'

/** What `held.json` holds: the rules the run held for and the size of its change. */
export type HeldRecord = { rules: string[]; files: number; lines: number; reviewId?: string }

/** The append-only file of releases, in the tracker's state directory. */
export const RELEASED_FILE = 'released.jsonl'

/** One line of `released.jsonl`: a person posted the held review of `head`. */
export type ReleaseRecord = HeldRecord & {
  repo: string
  pr: number
  head: string
  postedAt: string
}

/**
 * Empties and recreates a run directory for a new run, keeping `held.json`: a `--force` re-run of
 * a held head must not lose the file before a person posts that review.
 */
export function resetRunDir(out: string): void {
  const file = join(out, HELD_FILE)
  const kept = existsSync(file) ? readFileSync(file) : undefined
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  if (kept !== undefined) writeFileSync(file, kept)
}

/** The `held.json` beside `input`, `{}` when there is none. */
export function readHeld(io: TrackerIo, input: string): Record<string, unknown> {
  return readJson((path) => io.read(path), join(dirname(resolve(input)), HELD_FILE))
}

/**
 * Records a release when a person ran `code-reviewer post` on `input`, the review of a run that
 * held: one line with the held rules and size, copied from the run's `held.json`. It does so only
 * when the posted review is the one the hold was decided on (`reviewId`, kept in `held.json`): a
 * replacement a `--force` re-run wrote beside the old `held.json`, or another draft of the head,
 * releases nothing. The automatic post of `run` never calls this. A run with no `held.json`, or
 * with no carried rule, adds nothing.
 */
export function recordRelease(
  io: TrackerIo,
  run: {
    repo: string
    pr: number
    head: string
    input: string
    reviewId?: string | undefined
    /** The `held.json` read before the post; read now when absent. */
    held?: Record<string, unknown> | undefined
  },
): void {
  const held = run.held ?? readHeld(io, run.input)
  const rules = (Array.isArray(held.rules) ? held.rules : []).filter((rule: unknown) =>
    (CARRIED_RULES as readonly unknown[]).includes(rule),
  )
  const files = asNumber(held.files)
  const lines = asNumber(held.lines)
  const heldId = asString(held.reviewId)
  if (heldId === null || run.reviewId !== heldId) return
  if (rules.length === 0 || files === null || lines === null) return
  const record: ReleaseRecord = {
    repo: run.repo,
    pr: run.pr,
    head: run.head,
    rules,
    files,
    lines,
    postedAt: io.now().toISOString(),
  }
  // Private: it holds paths and sizes of pull requests, so only this user reads it.
  io.append(join(io.dir, RELEASED_FILE), `${JSON.stringify(record)}\n`, 0o600)
}

/**
 * The rules a person released on this pull request, from `released.jsonl` alone: only this
 * machine's own `post` writes it, so a pull request's text and labels cannot make a release. The
 * newest release of each rule wins; a malformed line is skipped.
 */
export function readReleased(io: TrackerIo, repo: string, pr: number): Released {
  const released: Released = {}
  const at: Partial<Record<CarriedRule, string>> = {}
  const text = io.read(join(io.dir, RELEASED_FILE)) ?? ''
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const record = readJson(() => line, '')
    const postedAt = asString(record.postedAt)
    const head = asString(record.head)
    const files = asNumber(record.files)
    const lines = asNumber(record.lines)
    const rules = Array.isArray(record.rules) ? record.rules : []
    if (postedAt === null || head === null || files === null || lines === null) continue
    if (record.pr !== pr || asString(record.repo)?.toLowerCase() !== repo.toLowerCase()) continue
    for (const rule of CARRIED_RULES) {
      if (!rules.includes(rule) || (at[rule] ?? '') > postedAt) continue
      at[rule] = postedAt
      released[rule] = { head, files, lines }
    }
  }
  return released
}
