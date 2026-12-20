import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

function readHolder(path: string): LockHolder | undefined {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  try {
    const { pid, startedAt } = JSON.parse(text) as Partial<LockHolder>
    return typeof pid === 'number' && typeof startedAt === 'string' ? { pid, startedAt } : undefined
  } catch {
    return undefined
  }
}

/**
 * Takes the machine's dispatch lock, or throws a `Precondition` (a configuration-problem stop)
 * naming the holder's pid and start time. A lock whose holder process is gone, or that holds no
 * readable holder, is stale and is replaced. The create is exclusive, so of two dispatchers started
 * at once exactly one wins. Returns the release, which removes the file only while it is still ours.
 */
export function takeDispatchLock(dir: string, env: LockEnv): () => void {
  const path = lockFile(dir)
  const mine: LockHolder = { pid: env.pid, startedAt: env.now().toISOString() }
  mkdirSync(dirname(path), { recursive: true })
  const release = () => {
    const held = readHolder(path)
    if (held?.pid === mine.pid && held.startedAt === mine.startedAt) rmSync(path, { force: true })
  }
  try {
    writeFileSync(path, JSON.stringify(mine), { flag: 'wx' })
    return release
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const holder = readHolder(path)
  if (holder !== undefined && env.isAlive(holder.pid)) {
    throw new Precondition(
      `another dispatcher holds ${path}: pid ${holder.pid}, started ${holder.startedAt}. Only one agent or daemon dispatches per machine.`,
    )
  }
  // Stale: its holder is gone. A contender that wins the race to recreate it makes this create fail.
  rmSync(path, { force: true })
  writeFileSync(path, JSON.stringify(mine), { flag: 'wx' })
  return release
}
