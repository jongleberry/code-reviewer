import { createHash } from 'node:crypto'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { Precondition } from '../run/preflight.mts'
import { lockFile, processLockEnv, takeDispatchLock, type LockEnv } from './lock.mts'

const claimFile = (stale: string) =>
  `${lockFile(dir)}.takeover.${createHash('sha256').update(stale).digest('hex').slice(0, 16)}`

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dispatch-lock-'))
})
afterEach(() => {
  chmodSync(dir, 0o700)
  rmSync(dir, { recursive: true, force: true })
})

const env = (pid: number, alive: number[] = []): LockEnv => ({
  pid,
  now: () => new Date('2026-12-19T01:00:00.000Z'),
  isAlive: (other) => alive.includes(other),
})

describe('takeDispatchLock', () => {
  it('writes the holder and removes the file on release', () => {
    const release = takeDispatchLock(dir, env(100))
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8'))).toEqual({
      pid: 100,
      startedAt: '2026-12-19T01:00:00.000Z',
    })
    release()
    expect(() => readFileSync(lockFile(dir))).toThrow(/ENOENT/u)
  })

  it('refuses before any work, naming the live holder', () => {
    takeDispatchLock(dir, env(100))
    const second = () => takeDispatchLock(dir, env(200, [100]))
    expect(second).toThrow(Precondition)
    expect(second).toThrow('pid 100, started 2026-12-19T01:00:00.000Z')
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(100)
  })

  it('replaces a lock whose holder process is gone', () => {
    takeDispatchLock(dir, env(100))
    takeDispatchLock(dir, env(200, []))
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(200)
  })

  it.each(['not json', '{"pid":"x"}'])('replaces a lock with no readable holder: %s', (text) => {
    writeFileSync(lockFile(dir), text)
    takeDispatchLock(dir, env(200))
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(200)
  })

  it('passes on a file system failure other than a missing or stale lock', () => {
    mkdirSync(lockFile(dir))
    expect(() => takeDispatchLock(dir, env(100))).toThrow(/EISDIR/u)
  })

  it("does not let a second starter that found the same stale lock replace the first one's", () => {
    writeFileSync(lockFile(dir), JSON.stringify({ pid: 55, startedAt: 'old' }))
    // While the second starter checks the holder, the first replaces the stale lock with its own.
    const racing: LockEnv = {
      ...env(200),
      isAlive: () => {
        writeFileSync(lockFile(dir), JSON.stringify({ pid: 100, startedAt: 'fresh' }))
        return false
      },
    }
    expect(() => takeDispatchLock(dir, racing)).toThrow('another dispatcher took it first')
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8'))).toEqual({
      pid: 100,
      startedAt: 'fresh',
    })
    expect(readdirSync(dir)).toEqual(['dispatch.lock'])
  })

  it('stops while a live starter is replacing the same stale lock', () => {
    const stale = JSON.stringify({ pid: 55, startedAt: 'old' })
    writeFileSync(lockFile(dir), stale)
    writeFileSync(claimFile(stale), JSON.stringify({ pid: 300, startedAt: 'now' }))
    expect(() => takeDispatchLock(dir, env(200, [300]))).toThrow('is replacing the stale')
    expect(readFileSync(lockFile(dir), 'utf8')).toBe(stale)
  })

  it('takes over past a claim left by a starter that died', () => {
    const stale = JSON.stringify({ pid: 55, startedAt: 'old' })
    writeFileSync(lockFile(dir), stale)
    writeFileSync(claimFile(stale), JSON.stringify({ pid: 300, startedAt: 'then' }))
    takeDispatchLock(dir, env(200))
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(200)
    expect(readdirSync(dir)).toEqual(['dispatch.lock'])
  })

  it('does not delete a claim another starter put in place of the dead one it read', () => {
    const stale = JSON.stringify({ pid: 55, startedAt: 'old' })
    const winner = JSON.stringify({ pid: 400, startedAt: 'winner' })
    writeFileSync(lockFile(dir), stale)
    writeFileSync(claimFile(stale), JSON.stringify({ pid: 300, startedAt: 'then' }))
    const racing: LockEnv = {
      ...env(200),
      isAlive: (pid) => {
        // The other starter replaces the dead claim right after this one saw it.
        if (pid === 300) writeFileSync(claimFile(stale), winner)
        return false
      },
    }
    expect(() => takeDispatchLock(dir, racing)).toThrow('is replacing the stale')
    expect(readFileSync(claimFile(stale), 'utf8')).toBe(winner)
    expect(readFileSync(lockFile(dir), 'utf8')).toBe(stale)
  })

  it('stops while another starter holds the claim on the dead claim', () => {
    const stale = JSON.stringify({ pid: 55, startedAt: 'old' })
    const dead = JSON.stringify({ pid: 300, startedAt: 'then' })
    writeFileSync(lockFile(dir), stale)
    writeFileSync(claimFile(stale), dead)
    writeFileSync(
      `${claimFile(stale)}.takeover.${createHash('sha256').update(dead).digest('hex').slice(0, 16)}`,
      JSON.stringify({ pid: 500, startedAt: 'x' }),
    )
    expect(() => takeDispatchLock(dir, env(200))).toThrow('is replacing the stale')
    expect(readFileSync(lockFile(dir), 'utf8')).toBe(stale)
  })

  it('leaves the lock with its content in place and no temp file behind', () => {
    takeDispatchLock(dir, env(100))
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(100)
    expect(readdirSync(dir)).toEqual(['dispatch.lock'])
  })

  it('passes on a failure to create the lock', () => {
    chmodSync(dir, 0o500)
    expect(() => takeDispatchLock(dir, env(100))).toThrow(/EACCES/u)
  })

  it('leaves a lock another dispatcher took over alone when it releases', () => {
    const release = takeDispatchLock(dir, env(100))
    writeFileSync(lockFile(dir), JSON.stringify({ pid: 300, startedAt: 'later' }))
    release()
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(300)
  })

  it('does not fail a release when the file is already gone', () => {
    const release = takeDispatchLock(dir, env(100))
    rmSync(lockFile(dir))
    expect(release).not.toThrow()
  })
})

describe('processLockEnv', () => {
  it('sees this process alive and a free pid gone', () => {
    const real = processLockEnv()
    expect(real.pid).toBe(process.pid)
    expect(real.isAlive(process.pid)).toBe(true)
    expect(real.isAlive(2 ** 22 + 12345)).toBe(false)
    expect(real.now()).toBeInstanceOf(Date)
  })
})
