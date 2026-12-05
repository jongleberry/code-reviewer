import { randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { asRecord } from '../tracker/json.mts'

/** The sweep's deadline; a marker older than twice this is abandoned (the sweep is killed at the deadline). */
export const SWEEP_TIMEOUT_MS = 10 * 60 * 1000
export const LOCK_STALE_MS = SWEEP_TIMEOUT_MS * 2

/** The child of a sweep gets its parent's marker token here and runs without taking the marker again. */
export const SWEEP_TOKEN_ENV = 'CODE_REVIEWER_SWEEP_TOKEN'

/**
 * One file for the whole state directory, present only while a sweep or a manual `outcomes` run is
 * writing the shared store (`outcomes.jsonl`, `misses.jsonl`).
 */
export const runningFile = (dir: string) => join(dir, 'outcomes-sweep.running')

export type Held = { token: string; release(): void }
export type Refused = { token?: undefined; startedAt: string | null }

type Marker = { text: string; startedAt: string | null; token: string | null }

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
    const { startedAt, token } = asRecord(JSON.parse(text))
    return {
      text,
      startedAt: typeof startedAt === 'string' ? startedAt : null,
      token: typeof token === 'string' ? token : null,
    }
  } catch {
    return { text, startedAt: null, token: null }
  }
}

/** A marker is abandoned when it has no readable start time, or the start is older than `LOCK_STALE_MS`. */
const isStale = (marker: Marker, now: number) =>
  marker.startedAt === null || !(now - Date.parse(marker.startedAt) < LOCK_STALE_MS)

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
 * Takes the marker at `path`, or says who has it. Throws when the file system fails.
 *
 * A marker that is abandoned is taken over under a second exclusive file (`<path>.takeover`), so two
 * contenders that both saw it abandoned cannot both hold it: the one that holds the takeover file
 * reads the marker again, and removes and re-creates it only if it is still the abandoned one the
 * contender saw. A contender that does not get the takeover file skips and tries on its next run.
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
  const guard = `${path}.takeover`
  if (!createExclusive(guard, text)) {
    // A takeover that crashed is cleared, and the contender still skips this time.
    const other = readMarker(guard)
    if (other !== undefined && isStale(other, now.getTime())) rmSync(guard, { force: true })
    return { startedAt: seen.startedAt }
  }
  try {
    const current = readMarker(path)
    if (current?.text !== seen.text) return { startedAt: current?.startedAt ?? null }
    rmSync(path, { force: true })
    return createExclusive(path, text) ? held : { startedAt: null }
  } finally {
    rmSync(guard, { force: true })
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
