import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// An interleaving test needs a second process to act between two steps of the first: `step` runs
// after the real call named, which stands in for that other process.
const hooks = vi.hoisted(() => ({
  step: undefined as ((name: string, path: string) => void) | undefined,
}))
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return {
    ...real,
    readFileSync: ((path: string, ...rest: never[]) => {
      hooks.step?.('before-read', path)
      try {
        return (real.readFileSync as (...args: unknown[]) => unknown)(path, ...rest)
      } finally {
        hooks.step?.('read', path)
      }
    }) as typeof real.readFileSync,
    rmSync: ((path: string, ...rest: never[]) => {
      ;(real.rmSync as (...args: unknown[]) => unknown)(path, ...rest)
      hooks.step?.('rm', path)
    }) as typeof real.rmSync,
    linkSync: ((from: string, to: string) => {
      hooks.step?.('link', to)
      real.linkSync(from, to)
    }) as typeof real.linkSync,
  }
})

import {
  LOCK_MAX_HOLD_MS,
  LOCK_STALE_MS,
  acquireLock,
  readMarker,
  runningFile,
  withLock,
} from './lock.mts'

let dir: string
let path: string
const NOW = new Date('2026-12-05T12:00:00.000Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
/** A process id that no process has. */
const DEAD_PID = 2_147_483_647
const marker = (startedAt: string | null, token = 'other', pid = DEAD_PID) =>
  JSON.stringify({ startedAt, pid, token })
/** The name of generation `generation` of the claim to take over the abandoned marker `text`. */
const claimFor = (text: string, generation: number) =>
  `${path}.takeover.${createHash('sha256').update(text).digest('hex').slice(0, 16)}.${generation}`

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'outcomes-lock-'))
  path = runningFile(dir)
})

afterEach(() => {
  hooks.step = undefined
  rmSync(dir, { recursive: true, force: true })
})

describe('acquireLock', () => {
  it('lets exactly one of two acquirers hold the marker, and tells the other when it started', () => {
    const first = acquireLock(path, NOW)
    const second = acquireLock(path, new Date(NOW.getTime() + 1000))
    expect(first.token).toEqual(expect.any(String))
    expect(second).toEqual({ startedAt: NOW.toISOString() })
    expect(readMarker(path)?.token).toBe(first.token)
  })

  it('creates the state directory when it does not exist yet', () => {
    const nested = join(dir, 'a', 'b', 'running')
    expect(acquireLock(nested, NOW).token).toEqual(expect.any(String))
  })

  it('throws, rather than reporting a holder, when the file system fails', () => {
    mkdirSync(path)
    expect(() => acquireLock(path, NOW)).toThrow()
  })

  it('leaves a marker younger than twice the deadline alone', () => {
    writeFileSync(path, marker(ago(LOCK_STALE_MS - 1000)))
    expect(acquireLock(path, NOW)).toEqual({ startedAt: ago(LOCK_STALE_MS - 1000) })
    expect(readMarker(path)?.token).toBe('other')
  })

  it.each([
    ['older than twice the deadline', marker(ago(LOCK_STALE_MS + 1000))],
    ['written by the version before this one (no start)', JSON.stringify({ startedAt: null })],
    ['not JSON', 'half a mar'],
  ])('takes over a marker that is %s', (_name, text) => {
    writeFileSync(path, text)
    const lock = acquireLock(path, NOW)
    expect(lock.token).toEqual(expect.any(String))
    expect(readMarker(path)?.token).toBe(lock.token)
    expect(readdirSync(dir).filter((name) => name.includes('takeover'))).toEqual([])
  })

  it('lets only one of two contenders that both saw the same abandoned marker take it over', () => {
    writeFileSync(path, marker(ago(LOCK_STALE_MS + 1000), 'dead'))
    let rival: ReturnType<typeof acquireLock> | undefined
    let fired = false
    // Contender B has read the abandoned marker; contender A takes it over before B goes on.
    hooks.step = (name, file) => {
      if (name !== 'read' || file !== path || fired) return
      fired = true
      rival = acquireLock(path, NOW)
    }
    const loser = acquireLock(path, NOW)
    expect(rival?.token).toEqual(expect.any(String))
    expect(loser).toEqual({ startedAt: NOW.toISOString() })
    expect(readMarker(path)?.token).toBe(rival?.token)
  })

  it('skips, leaving the marker, when it is replaced before the takeover reads it again', () => {
    writeFileSync(path, marker(ago(LOCK_STALE_MS + 1000), 'dead'))
    let reads = 0
    hooks.step = (name, file) => {
      if (name !== 'read' || file !== path || ++reads !== 1) return
      rmSync(path)
      writeFileSync(path, marker(ago(1000), 'fresh'))
    }
    expect(acquireLock(path, NOW)).toEqual({ startedAt: ago(1000) })
    expect(readMarker(path)?.token).toBe('fresh')
  })

  it('skips when the marker is gone before the takeover reads it again', () => {
    writeFileSync(path, marker(ago(LOCK_STALE_MS + 1000), 'dead'))
    let reads = 0
    hooks.step = (name, file) => {
      if (name === 'read' && file === path && ++reads === 1) rmSync(path)
    }
    expect(acquireLock(path, NOW)).toEqual({ startedAt: null })
  })

  it('skips when another process creates the marker right after the takeover removed it', () => {
    writeFileSync(path, marker(ago(LOCK_STALE_MS + 1000), 'dead'))
    hooks.step = (name, file) => {
      if (name === 'rm' && file === path) writeFileSync(path, marker(ago(0), 'rival'))
    }
    expect(acquireLock(path, NOW)).toEqual({ startedAt: null })
    expect(readMarker(path)?.token).toBe('rival')
  })

  it('skips while another contender holds the claim, whatever the order they tried in', () => {
    const abandoned = marker(ago(LOCK_STALE_MS + 1000), 'dead')
    writeFileSync(path, abandoned)
    writeFileSync(claimFor(abandoned, 0), marker(ago(1000)))
    expect(acquireLock(path, NOW)).toEqual({ startedAt: ago(LOCK_STALE_MS + 1000) })
    expect(readMarker(path)?.token).toBe('dead')
    expect(readMarker(claimFor(abandoned, 0))?.token).toBe('other')
  })

  it('moves on to the next generation of the claim when the holder of one crashed, and deletes none a contender may hold', () => {
    const abandoned = marker(ago(LOCK_STALE_MS + 1000), 'dead')
    writeFileSync(path, abandoned)
    writeFileSync(claimFor(abandoned, 0), marker(ago(LOCK_STALE_MS + 1000)))
    // A second contender's claim, made live while the first one crashed: this one skips.
    writeFileSync(claimFor(abandoned, 1), marker(ago(1000), 'live-contender'))
    expect(acquireLock(path, NOW).token).toBeUndefined()
    expect(readMarker(claimFor(abandoned, 1))?.token).toBe('live-contender')
    expect(readMarker(claimFor(abandoned, 0))).toBeDefined()

    rmSync(claimFor(abandoned, 1))
    const lock = acquireLock(path, NOW)
    expect(readMarker(path)?.token).toBe(lock.token)
    expect(readdirSync(dir).filter((name) => name.includes('takeover'))).toEqual([])
  })

  it('skips when the claim it tried vanished: the takeover it lost to is already done', () => {
    const abandoned = marker(ago(LOCK_STALE_MS + 1000), 'dead')
    writeFileSync(path, abandoned)
    writeFileSync(claimFor(abandoned, 0), marker(ago(1000)))
    hooks.step = (name, file) => {
      if (name === 'read' && file === claimFor(abandoned, 0)) rmSync(file)
    }
    expect(acquireLock(path, NOW).token).toBeUndefined()
  })

  it('keeps the marker of a manual run that is still alive past twice the deadline, up to a day', () => {
    writeFileSync(path, marker(ago(LOCK_STALE_MS + 1000), 'manual', process.pid))
    expect(acquireLock(path, NOW)).toEqual({ startedAt: ago(LOCK_STALE_MS + 1000) })
    expect(readMarker(path)?.token).toBe('manual')

    writeFileSync(path, marker(ago(LOCK_MAX_HOLD_MS + 1000), 'manual', process.pid))
    expect(acquireLock(path, NOW).token).toEqual(expect.any(String))
  })

  it('creates the marker when its holder released it between the failed create and the read', () => {
    writeFileSync(path, marker(ago(1000)))
    let fired = false
    hooks.step = (name, file) => {
      if (name !== 'before-read' || file !== path || fired) return
      fired = true
      rmSync(path)
    }
    const lock = acquireLock(path, NOW)
    expect(readMarker(path)?.token).toBe(lock.token)
  })

  it('skips when another process takes the marker again right after it was found released', () => {
    writeFileSync(path, marker(ago(1000)))
    let fired = false
    hooks.step = (name, file) => {
      if (file !== path || fired) return
      if (name === 'before-read') rmSync(path)
      if (name === 'read') {
        fired = true
        writeFileSync(path, marker(ago(0), 'rival'))
      }
    }
    expect(acquireLock(path, NOW)).toEqual({ startedAt: null })
    expect(readMarker(path)?.token).toBe('rival')
  })

  it('throws a failure to link that is not an existing marker', () => {
    hooks.step = (name) => {
      if (name === 'link') throw new Error('EPERM: operation not permitted')
    }
    expect(() => acquireLock(path, NOW)).toThrow('EPERM')
  })
})

describe('release', () => {
  it('removes the marker its holder created', () => {
    const lock = acquireLock(path, NOW)
    ;(lock as { release(): void }).release()
    expect(readMarker(path)).toBeUndefined()
  })

  it("leaves another holder's marker alone", () => {
    const lock = acquireLock(path, NOW) as { release(): void }
    // This holder was judged abandoned and another took over.
    writeFileSync(path, marker(ago(0), 'the-new-holder'))
    lock.release()
    expect(readMarker(path)?.token).toBe('the-new-holder')
  })

  it('does nothing when the marker is already gone', () => {
    const lock = acquireLock(path, NOW) as { release(): void }
    rmSync(path)
    expect(() => lock.release()).not.toThrow()
  })
})

describe('withLock', () => {
  it('runs the work holding the marker and releases it after, even when the work throws', async () => {
    let during: string | undefined
    await withLock(path, NOW, undefined, async () => {
      during = readMarker(path)?.token ?? undefined
    })
    expect(during).toEqual(expect.any(String))
    expect(readMarker(path)).toBeUndefined()

    await expect(
      withLock(path, NOW, undefined, async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(readMarker(path)).toBeUndefined()
  })

  it('refuses before any work, saying a sweep is running and when it started', async () => {
    writeFileSync(path, marker(ago(5000)))
    const work = vi.fn(async () => 'done')
    await expect(withLock(path, NOW, undefined, work)).rejects.toThrow(
      `already writing the store (started ${ago(5000)})`,
    )
    expect(work).not.toHaveBeenCalled()
    expect(readMarker(path)?.token).toBe('other')
  })

  it('names an unknown start time when the holder wrote none', async () => {
    // A marker the takeover cannot claim: its claim is held by a live contender.
    const legacy = JSON.stringify({ startedAt: null })
    writeFileSync(path, legacy)
    writeFileSync(claimFor(legacy, 0), marker(ago(1000)))
    await expect(withLock(path, NOW, undefined, async () => 1)).rejects.toThrow(
      'started at an unknown time',
    )
  })

  it("runs without taking the marker when it carries the marker's own token, as a sweep's child does", async () => {
    writeFileSync(path, marker(ago(5000), 'sweep-token'))
    const work = vi.fn(async () => 'done')
    await expect(withLock(path, NOW, 'sweep-token', work)).resolves.toBe('done')
    expect(readMarker(path)?.token).toBe('sweep-token')
  })

  it("refuses a token that is not the marker's", async () => {
    writeFileSync(path, marker(ago(5000), 'sweep-token'))
    await expect(withLock(path, NOW, 'old-token', async () => 1)).rejects.toThrow('already writing')
  })
})
