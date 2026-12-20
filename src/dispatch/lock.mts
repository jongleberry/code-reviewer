import { createHash, randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { Precondition } from '../run/preflight.mts'

/** One file in the state directory: the dispatcher (agent or daemon) that owns this machine. */
export const lockFile = (dir: string) => join(dir, 'dispatch.lock')

export type LockHolder = { pid: number; startedAt: string }

export type LockEnv = {
  pid: number
  now(): Date
  /** Whether a process with this id exists. */
  isAlive(pid: number): boolean
}

export const processLockEnv = (): LockEnv => ({
  pid: process.pid,
  now: () => new Date(),
  isAlive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      // EPERM means the process exists under another user.
      return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
  },
})

/** The file's text, or undefined when there is none. */
function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** The holder a lock text names; text that is not a holder names none. */
function parseHolder(text: string | undefined): LockHolder | undefined {
  try {
    const { pid, startedAt } = JSON.parse(text ?? '') as Partial<LockHolder>
    return typeof pid === 'number' && typeof startedAt === 'string' ? { pid, startedAt } : undefined
  } catch {
    return undefined
  }
}

/**
 * Creates `path` with `text` already in it, or not at all: the text goes to a private temp file,
 * which is hard-linked to `path`. The link fails when `path` exists, so exactly one creator wins and
 * a reader never sees an empty lock.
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

const hashOf = (text: string | undefined) =>
  createHash('sha256').update(String(text)).digest('hex').slice(0, 16)
const takeoverFile = (path: string, text: string | undefined) => `${path}.takeover.${hashOf(text)}`

/**
 * Takes the claim to replace a stale lock. A claim left by a dead starter is replaced the same way,
 * under a claim named for its text, so two starters that both found it dead cannot delete each
 * other's new claim: one wins the second claim, and compares the text before it removes anything.
 */
function takeClaim(claim: string, text: string, env: LockEnv, path: string): void {
  if (createExclusive(claim, text)) return
  const dead = readText(claim)
  const other = parseHolder(dead)
  if (other !== undefined && env.isAlive(other.pid))
    throw new Precondition(`another dispatcher is replacing the stale ${path} (pid ${other.pid}).`)
  const second = takeoverFile(claim, dead)
  if (!createExclusive(second, text))
    throw new Precondition(`another dispatcher is replacing the stale ${path}: ${second}.`)
  try {
    if (readText(claim) === dead) rmSync(claim, { force: true })
    if (!createExclusive(claim, text))
      throw new Precondition(`another dispatcher is replacing the stale ${path}.`)
  } finally {
    rmSync(second, { force: true })
  }
}

/**
 * Takes the machine's dispatch lock, or throws a `Precondition` (a configuration-problem stop)
 * naming the holder's pid and start time. A lock whose holder process is gone, or that names no
 * holder, is stale. A stale lock is replaced only under a takeover claim named for its exact text,
 * and only while it still holds that text, so two starters that both found it stale cannot remove
 * each other's new lock. Returns the release, which removes the file only while it is still ours.
 */
export function takeDispatchLock(dir: string, env: LockEnv): () => void {
  const path = lockFile(dir)
  const text = JSON.stringify({ pid: env.pid, startedAt: env.now().toISOString() })
  mkdirSync(dirname(path), { recursive: true })
  const release = () => {
    if (readText(path) === text) rmSync(path, { force: true })
  }
  if (createExclusive(path, text)) return release
  const seen = readText(path)
  const holder = parseHolder(seen)
  if (holder !== undefined && env.isAlive(holder.pid)) {
    throw new Precondition(
      `another dispatcher holds ${path}: pid ${holder.pid}, started ${holder.startedAt}. Only one agent or daemon dispatches per machine.`,
    )
  }
  const claim = takeoverFile(path, seen)
  takeClaim(claim, text, env, path)
  try {
    if (readText(path) === seen) rmSync(path, { force: true })
    if (createExclusive(path, text)) return release
    throw new Precondition(`could not take ${path}: another dispatcher took it first.`)
  } finally {
    rmSync(claim, { force: true })
  }
}
