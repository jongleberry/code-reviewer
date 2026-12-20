import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const link = vi.hoisted(() => ({
  fail: undefined as undefined | ((path: string) => string | undefined),
}))

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return {
    ...real,
    linkSync: (from: string, to: string) => {
      const code = link.fail?.(to)
      if (code !== undefined) throw Object.assign(new Error(code), { code })
      real.linkSync(from, to)
    },
  }
})

import { lockFile, takeDispatchLock, type LockEnv } from './lock.mts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dispatch-link-'))
})
afterEach(() => {
  link.fail = undefined
  rmSync(dir, { recursive: true, force: true })
})

const env: LockEnv = { pid: 200, now: () => new Date(0), isAlive: () => false }

it('passes on a link failure that is not an existing lock', () => {
  link.fail = () => 'EPERM'
  expect(() => takeDispatchLock(dir, env)).toThrow('EPERM')
})

it('stops when another starter takes the claim again after a dead one was cleared', () => {
  writeFileSync(lockFile(dir), JSON.stringify({ pid: 55, startedAt: 'old' }))
  link.fail = (path) => (path.includes('.takeover.') ? 'EEXIST' : undefined)
  expect(() => takeDispatchLock(dir, env)).toThrow('another dispatcher is replacing the stale')
})
