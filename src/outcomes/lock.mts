import { createHash, randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { asRecord } from '../tracker/json.mts'

/** The whole sweep, every owner, is aborted after this long: the `outcomes` child is killed (a call to the CLI tools it had in flight may still finish by itself). */
export const SWEEP_TIMEOUT_MS = 10 * 60 * 1000

/**
 * A marker older than twice the sweep deadline whose holder process is gone is abandoned. A manual
 * run has no deadline, so its marker is kept while its process lives, up to `LOCK_MAX_HOLD_MS` (a
 * process id can be reused after a crash).
 */
export const LOCK_STALE_MS = SWEEP_TIMEOUT_MS * 2
export const LOCK_MAX_HOLD_MS = 24 * 60 * 60 * 1000

/** The child of a sweep gets its parent's marker token here and runs without taking the marker again. */
export const SWEEP_TOKEN_ENV = 'CODE_REVIEWER_SWEEP_TOKEN'

/**
 * One file for the whole state directory, present only while a sweep or a manual `outcomes` run is
 * writing the shared store (`outcomes.jsonl`, `misses.jsonl`).
 */
export const runningFile = (dir: string) => join(dir, 'outcomes-sweep.running')

export type Held = { token: string; release(): void }
export type Refused = { token?: undefined; startedAt: string | null }

type Marker = { text: string; startedAt: string | null; token: string | null; pid: number | null }

/** The marker at `path`, or undefined when there is none; a file that is not a marker has no start or token. */
export function readMarker(path: string): Marker | undefined {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  try {
    const { startedAt, token, pid } = asRecord(JSON.parse(text))
    return {
      text,
      startedAt: typeof startedAt === 'string' ? startedAt : null,
      token: typeof token === 'string' ? token : null,
      pid: typeof pid === 'number' ? pid : null,
    }
  } catch {
    return { text, startedAt: null, token: null, pid: null }
  }
}

/** Whether a process with this id exists (signal 0 only checks). */
function isAlive(pid: number | null): boolean {
  if (pid === null) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * A marker is abandoned when it has no readable start time; or it is older than `LOCK_STALE_MS` and
 * its holder process is gone; or it is older than `LOCK_MAX_HOLD_MS`.
 */
function isStale(marker: Marker, now: number): boolean {
  if (marker.startedAt === null) return true
  const age = now - Date.parse(marker.startedAt)
  if (!(age < LOCK_MAX_HOLD_MS)) return true
  return !(age < LOCK_STALE_MS) && !isAlive(marker.pid)
}

/**
 * Creates `path` with `text` in full or not at all: the text goes to a private temp file, which is
 * hard-linked to `path`. The link fails when `path` exists, so exactly one creator wins, and a reader
 * never sees half a marker.
 */
function createExclusive(path: string, text: string): boolean {
  const temp = `${path}.${process.pid}.${randomUUID()}.tmp`
  writeFileSync(temp, text)
  try {
    linkSync(temp, path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  } finally {
    rmSync(temp, { force: true })
  }
}

/**
 * Claims the right to replace the abandoned marker `seen`: an exclusive create of a file named for
 * that marker's text and a generation. A file is never deleted by a contender, so one it saw cannot be
 * replaced by another's: of all contenders only one creates a given name. A claim whose holder
 * crashed is abandoned by the same rule as a marker, and the next generation is tried. Returns the
 * claim and the abandoned ones before it, or undefined when a live contender holds the claim.
 */
function claimTakeover(path: string, seen: Marker, text: string, now: number) {
  const base = `${path}.takeover.${createHash('sha256').update(seen.text).digest('hex').slice(0, 16)}`
  const older: string[] = []
  for (let generation = 0; ; generation++) {
    const claim = `${base}.${generation}`
    if (createExclusive(claim, text)) return { claim, older }
    const other = readMarker(claim)
    if (other === undefined || !isStale(other, now)) return undefined
    older.push(claim)
  }
}

/**
 * Takes the marker at `path`, or says who has it. Throws when the file system fails.
 *
 * A marker that is abandoned is taken over under a claim (`claimTakeover`), so two contenders that
 * both saw it abandoned cannot both hold it: the one that holds the claim reads the marker again, and
 * removes and re-creates it only if it is still the abandoned one the contender saw. A contender
 * without the claim skips and tries on its next run.
 */
export function acquireLock(path: string, now: Date): Held | Refused {
  mkdirSync(dirname(path), { recursive: true })
  const token = randomUUID()
  const text = `${JSON.stringify({ startedAt: now.toISOString(), pid: process.pid, token })}\n`
  const held: Held = { token, release: () => release(path, token) }
  if (createExclusive(path, text)) return held
  const seen = readMarker(path)
  if (seen === undefined) return createExclusive(path, text) ? held : { startedAt: null }
  if (!isStale(seen, now.getTime())) return { startedAt: seen.startedAt }
  const taken = claimTakeover(path, seen, text, now.getTime())
  if (taken === undefined) return { startedAt: seen.startedAt }
  try {
    const current = readMarker(path)
    if (current?.text !== seen.text) return { startedAt: current?.startedAt ?? null }
    rmSync(path, { force: true })
    return createExclusive(path, text) ? held : { startedAt: null }
  } finally {
    for (const claim of [taken.claim, ...taken.older]) rmSync(claim, { force: true })
  }
}

/** Removes the marker only when this holder's token is the one in it. */
function release(path: string, token: string): void {
  if (readMarker(path)?.token === token) rmSync(path, { force: true })
}

/**
 * Runs `work` holding the marker, and releases it after. Throws, before any work, when someone else
 * holds it. A child of a sweep (its token is in `SWEEP_TOKEN_ENV` and is the marker's) runs without
 * taking it.
 */
export async function withLock<T>(
  path: string,
  now: Date,
  inherited: string | undefined,
  work: () => Promise<T>,
): Promise<T> {
  if (inherited !== undefined && readMarker(path)?.token === inherited) return work()
  const lock = acquireLock(path, now)
  if (lock.token === undefined) {
    throw new Error(
      `an outcomes sweep or run is already writing the store (started ${lock.startedAt ?? 'at an unknown time'}); try again when it ends.`,
    )
  }
  try {
    return await work()
  } finally {
    lock.release()
  }
}
