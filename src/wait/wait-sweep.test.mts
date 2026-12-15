import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { REQUESTED, labelEvent, result, setup } from './wait-fake-io.mts'
import { SWEEP_RETRY_MS, readSweepRecord, sweepFile, type Sweep } from './sweep.mts'
import { SWEEP_TIMEOUT_MS, runningFile } from '../outcomes/lock.mts'
import { wait } from './wait.mts'

let dir: string
const today = () => new Date().toISOString().slice(0, 10)
const file = (owner = 'acme') => sweepFile(dir, owner)
const record = (owner = 'acme') => readSweepRecord(readFileSync(file(owner), 'utf8'))
const released = () => !existsSync(runningFile(dir))
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const waitsForAbort: Sweep['owner'] = (_owner, signal) =>
  new Promise((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(new Error('aborted'))),
  )

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-sweep-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

/** A test's owner step; one that returns nothing reads as a complete run. */
type TestSweep = Partial<Omit<Sweep, 'owner'>> & {
  owner?: (owner: string, signal: AbortSignal, token: string) => Promise<{ behind: number } | void>
}

function start(
  sweep: TestSweep | undefined,
  options: {
    calls?: Parameters<typeof setup>[0]['calls']
    owners?: string[]
    timeoutMs?: number
    /** Makes the tracker's read of a file throw (the poll's own cursor read is untouched). */
    failRead?: (path: string) => boolean
    /** The tracker's clock: starts at `from` and moves on a minute at every reading. */
    from?: string
  } = {},
) {
  const fake = setup({ calls: options.calls ?? [result([])], stateDir: dir, labels: [REQUESTED] })
  const owner = vi.fn(
    async (name: string, signal: AbortSignal, token: string) =>
      (await sweep?.owner?.(name, signal, token)) ?? { behind: 0 },
  )
  const digest = vi.fn(sweep?.digest ?? (async () => undefined))
  if (sweep !== undefined) fake.run.sweep = { owner, digest }
  const { failRead, from } = options
  const real = fake.deps.tracker()
  let readings = 0
  fake.deps.tracker.mockReturnValue({
    ...real,
    read: (path: string) => {
      if (failRead?.(path)) throw new Error('permission denied')
      return real.read(path)
    },
    now: () => (from === undefined ? real.now() : new Date(Date.parse(from) + readings++ * 60_000)),
  })
  const waitOptions = {
    ...fake.waitOptions,
    owners: options.owners ?? fake.waitOptions.owners,
    ...(options.timeoutMs === undefined ? {} : { sweepTimeoutMs: options.timeoutMs }),
  }
  return { owner, digest, harness: fake.harness, go: () => wait(waitOptions, fake.deps, fake.run) }
}

describe('wait: the daily outcomes sweep', () => {
  it('runs once when the last success is before today, records the day, and runs no more that day', async () => {
    writeFileSync(file(), JSON.stringify({ day: '2020-01-01', attemptAt: ago(86_400_000) }))
    const first = start({})
    const out = await first.go()
    expect(first.owner).toHaveBeenCalledExactlyOnceWith(
      'acme',
      expect.any(AbortSignal),
      expect.any(String),
    )
    expect(first.digest).toHaveBeenCalledOnce()
    expect(record().day).toBe(today())
    expect(released()).toBe(true)
    expect(out.problems).toEqual([])

    const second = start({})
    await second.go()
    expect(second.owner).not.toHaveBeenCalled()
    expect(second.digest).not.toHaveBeenCalled()
  })

  it('finishes before the poll reads anything or the cursor is written', async () => {
    const cursor = join(dir, 'wait-test.cursor')
    let polledDuringSweep = true
    let cursorDuringSweep = true
    const run = start({
      owner: async () => {
        polledDuringSweep = run.harness.mock.calls.length > 0
        cursorDuringSweep = existsSync(cursor)
      },
    })
    await run.go()
    expect(polledDuringSweep).toBe(false)
    expect(cursorDuringSweep).toBe(false)
    expect(run.harness).toHaveBeenCalledOnce()
  })

  it('sweeps every owner that is due, then writes the digest once', async () => {
    const run = start({}, { owners: ['acme', 'widgets'] })
    await run.go()
    expect(run.owner.mock.calls.map(([owner]) => owner)).toEqual(['acme', 'widgets'])
    expect(run.digest).toHaveBeenCalledOnce()
    expect(record('widgets').day).toBe(today())
  })

  it('is skipped, writing nothing, when no sweep is configured', async () => {
    const out = await start(undefined).go()
    expect(out.problems).toEqual([])
    expect(existsSync(file())).toBe(false)
    expect(existsSync(runningFile(dir))).toBe(false)
  })

  it('reports a failing sweep in problems, still returns the work, and does not retry on the next poll', async () => {
    const failing = start(
      {
        owner: async () => {
          throw new Error('rate limited')
        },
      },
      { calls: [result([labelEvent(4)])] },
    )
    const out = await failing.go()
    expect(out.outcome).toBe('work')
    expect(out.requests).toHaveLength(1)
    expect(out.problems).toEqual(['outcomes sweep for acme failed: rate limited'])
    // The owner may have stored results before it failed, so the digest is still written.
    expect(failing.digest).toHaveBeenCalledOnce()
    expect(record().day).toBeNull()
    expect(released()).toBe(true)

    const again = start({})
    await again.go()
    expect(again.owner).not.toHaveBeenCalled()
  })

  it('goes on to the next owner after one fails', async () => {
    const run = start(
      {
        owner: async (owner) => {
          if (owner === 'acme') throw new Error('boom')
        },
      },
      { owners: ['acme', 'widgets'] },
    )
    const out = await run.go()
    expect(out.problems).toEqual(['outcomes sweep for acme failed: boom'])
    expect(record('widgets').day).toBe(today())
  })

  it('aborts a sweep at its deadline, skips the owners after it, and still polls', async () => {
    const run = start(
      { owner: waitsForAbort },
      { owners: ['acme', 'widgets'], timeoutMs: 5, calls: [result([labelEvent(4)])] },
    )
    const out = await run.go()
    expect(run.owner).toHaveBeenCalledOnce()
    expect(out.problems).toEqual([
      'outcomes sweep for acme stopped after 0s; it is retried in an hour',
    ])
    expect(out.outcome).toBe('work')
    expect(record().day).toBeNull()
    expect(released()).toBe(true)
  })

  it('retries a failed sweep once an hour has passed', async () => {
    writeFileSync(file(), JSON.stringify({ day: null, attemptAt: ago(SWEEP_RETRY_MS + 1000) }))
    const run = start({})
    await run.go()
    expect(run.owner).toHaveBeenCalledOnce()
    expect(record().day).toBe(today())
  })

  it('drains 650 PRs under one deadline and writes one digest', async () => {
    let remaining = 650
    const run = start({
      owner: async () => {
        remaining -= 50
        return { behind: remaining }
      },
    })
    await run.go()
    expect(run.owner).toHaveBeenCalledTimes(13)
    expect(new Set(run.owner.mock.calls.map(([, signal]) => signal)).size).toBe(1)
    expect(run.digest).toHaveBeenCalledOnce()
    expect(record().day).toBe(today())
  })

  it('keeps the latest count when the deadline interrupts a later batch', async () => {
    const owner = vi
      .fn(waitsForAbort)
      .mockResolvedValueOnce({ behind: 65 })
      .mockResolvedValueOnce({ behind: 15 })
    const run = start({ owner }, { timeoutMs: 20, owners: ['acme', 'widgets'] })
    const out = await run.go()
    expect(record()).toMatchObject({ day: null, behind: 15, failedSince: null })
    expect(existsSync(file('widgets'))).toBe(false)
    expect(out.problems).toEqual([])
    expect(run.digest).toHaveBeenCalledOnce()
  })

  it('records no day and no failure when the backlog stalls, and resumes in an hour', async () => {
    writeFileSync(file(), JSON.stringify({ day: '2020-01-01', attemptAt: ago(86_400_000) }))
    const run = start({ owner: async () => ({ behind: 3 }) })
    const out = await run.go()
    expect(run.owner).toHaveBeenCalledTimes(2)
    expect(record()).toMatchObject({ day: '2020-01-01', behind: 3, failedSince: null })
    expect(out.problems).toEqual([])
    const soon = start({})
    await soon.go()
    expect(soon.owner).not.toHaveBeenCalled()
  })

  it("reports a successful sweep's warnings, the first few and a count of the rest", async () => {
    const warnings = ['one', 'two', 'three', 'four', 'five']
    const run = start({ owner: async () => ({ behind: 0, warnings }) })
    const out = await run.go()
    expect(out.problems).toEqual([
      'outcomes sweep for acme: one',
      'outcomes sweep for acme: two',
      'outcomes sweep for acme: three',
      'outcomes sweep for acme: 2 more warnings',
    ])
    expect(record().day).toBe(today())
  })

  it('fails an owner whose run reports a failure, and still reports its warnings', async () => {
    writeFileSync(file(), JSON.stringify({ day: '2020-01-01', attemptAt: ago(86_400_000) }))
    const run = start({
      owner: async () => ({
        behind: 0,
        failure: '1 pull request(s) could not be read',
        warnings: ['w'],
      }),
    })
    const out = await run.go()
    expect(out.problems).toEqual([
      'outcomes sweep for acme failed: 1 pull request(s) could not be read',
      'outcomes sweep for acme: w',
    ])
    expect(record()).toMatchObject({ day: '2020-01-01', failedSince: today() })
  })

  it('does not retry within the hour', async () => {
    writeFileSync(file(), JSON.stringify({ day: null, attemptAt: ago(1000) }))
    const run = start({})
    await run.go()
    expect(run.owner).not.toHaveBeenCalled()
  })

  it('lets one of two waits that start at the same moment sweep, and skips the other without a problem', async () => {
    let second: Awaited<ReturnType<ReturnType<typeof start>['go']>> | undefined
    let secondOwner: ReturnType<typeof start>['owner'] | undefined
    const first = start({
      owner: async () => {
        // The other wait reaches its sweep while the first one is inside its own.
        const other = start({})
        secondOwner = other.owner
        second = await other.go()
      },
    })
    const out = await first.go()
    expect(first.owner).toHaveBeenCalledOnce()
    expect(secondOwner).not.toHaveBeenCalled()
    expect(second?.problems).toEqual([])
    expect(out.problems).toEqual([])
    expect(released()).toBe(true)
  })

  it('does not start while a sweep for any owner is running, but does once that one is stale', async () => {
    writeFileSync(runningFile(dir), JSON.stringify({ startedAt: ago(1000) }))
    const blocked = start({})
    await blocked.go()
    expect(blocked.owner).not.toHaveBeenCalled()

    writeFileSync(runningFile(dir), JSON.stringify({ startedAt: ago(SWEEP_TIMEOUT_MS * 3) }))
    const stale = start({})
    await stale.go()
    expect(stale.owner).toHaveBeenCalledOnce()
  })

  it('records no success when the digest fails', async () => {
    const run = start({
      digest: async () => {
        throw new Error('disk full')
      },
    })
    const out = await run.go()
    expect(out.problems).toEqual(['outcomes digest or sweep record failed: disk full'])
    expect(record().day).toBeNull()
    expect(released()).toBe(true)
  })

  it('skips the sweep with a problem, and still polls, when the running marker cannot be taken', async () => {
    mkdirSync(runningFile(dir))
    const run = start({}, { calls: [result([labelEvent(4)])] })
    const out = await run.go()
    expect(run.owner).not.toHaveBeenCalled()
    expect(out.outcome).toBe('work')
    expect(out.problems).toEqual([
      expect.stringContaining('outcomes sweep skipped: the running marker could not be taken:'),
    ])
  })

  it('reports a marker that cannot be cleared without hiding the sweep failure, and still polls', async () => {
    const run = start(
      {
        owner: async () => {
          // The marker turns into something that cannot be read as a file.
          rmSync(runningFile(dir))
          mkdirSync(runningFile(dir))
          throw new Error('rate limited')
        },
      },
      { calls: [result([labelEvent(4)])] },
    )
    const out = await run.go()
    expect(out.outcome).toBe('work')
    expect(out.problems).toEqual([
      'outcomes sweep for acme failed: rate limited',
      expect.stringContaining(
        'outcomes sweep marker not cleared (sweeps resume once it is stale):',
      ),
    ])
  })

  it('reaches later owners when the first one uses the whole deadline every time', async () => {
    const first = start({ owner: waitsForAbort }, { owners: ['acme', 'widgets'], timeoutMs: 5 })
    await first.go()
    expect(first.owner.mock.calls.map(([owner]) => owner)).toEqual(['acme'])

    // An hour on: acme is due again (its attempt is old) but widgets was never attempted.
    writeFileSync(file(), JSON.stringify({ day: null, attemptAt: ago(SWEEP_RETRY_MS + 1000) }))
    const second = start({}, { owners: ['acme', 'widgets'] })
    await second.go()
    expect(second.owner.mock.calls.map(([owner]) => owner)).toEqual(['widgets', 'acme'])
  })

  it('polls from the time the wait began when there is no saved cursor, and from the cursor when there is', async () => {
    let during = 0
    const fresh = start({ owner: async () => void (during = Date.now()) })
    await fresh.go()
    const call = fresh.harness.mock.calls[0]?.[0]
    expect(call?.after).toBeUndefined()
    expect(call?.since).toBeInstanceOf(Date)
    expect(call?.since?.getTime()).toBeLessThanOrEqual(during)

    writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
    const resumed = start({})
    await resumed.go()
    expect(resumed.harness.mock.calls[0]?.[0]).toMatchObject({ after: 'saved' })
    expect(resumed.harness.mock.calls[0]?.[0]).not.toHaveProperty('since')
  })

  it('skips the sweep with a problem, and still polls, when a sweep state file cannot be read', async () => {
    for (const unreadable of [file()]) {
      writeFileSync(file(), JSON.stringify({ day: '2020-01-01', attemptAt: null }))
      const run = start(
        {},
        { calls: [result([labelEvent(4)])], failRead: (path) => path === unreadable },
      )
      const out = await run.go()
      expect(run.owner).not.toHaveBeenCalled()
      expect(out.outcome).toBe('work')
      expect(out.problems).toEqual([
        'outcomes sweep skipped: a sweep state file could not be read: permission denied',
      ])
    }
  })

  it('stamps each owner with the time of its own attempt, not the start of the sweep', async () => {
    const run = start({}, { owners: ['acme', 'widgets'], from: '2026-12-05T10:00:00Z' })
    await run.go()
    // Readings: wait start, sweep start, acme's attempt, widgets' attempt, the finish.
    expect(JSON.parse(readFileSync(file(), 'utf8')).attemptAt).toBe('2026-12-05T10:02:00.000Z')
    expect(JSON.parse(readFileSync(file('widgets'), 'utf8'))).toEqual({
      day: '2026-12-05',
      attemptAt: '2026-12-05T10:03:00.000Z',
    })
  })

  it('records the day on which the sweep finished when it ran across midnight', async () => {
    const run = start({}, { from: '2026-12-05T23:58:00Z' })
    await run.go()
    expect(record().day).toBe('2026-12-06')
  })

  it('keeps the first failed day of a run of failures, so a new owner failing on two days has failedSince on the first', async () => {
    const failing: Partial<Sweep> = {
      owner: async () => {
        throw new Error('boom')
      },
    }
    await start(failing, { from: '2026-12-05T10:00:00Z' }).go()
    expect(record()).toMatchObject({ day: null, failedSince: '2026-12-05' })
    await start(failing, { from: '2026-12-06T10:00:00Z' }).go()
    expect(record()).toMatchObject({ day: null, failedSince: '2026-12-05' })
  })

  it('sets failedSince to today when an established owner fails for the first time', async () => {
    writeFileSync(file(), JSON.stringify({ day: '2026-12-03', attemptAt: '2026-12-03T10:00:00Z' }))
    const run = start(
      {
        owner: async () => {
          throw new Error('boom')
        },
      },
      { from: '2026-12-05T10:00:00Z' },
    )
    await run.go()
    expect(record()).toMatchObject({ day: '2026-12-03', failedSince: '2026-12-05' })
  })

  it('clears failedSince when a sweep succeeds', async () => {
    writeFileSync(
      file(),
      JSON.stringify({
        day: null,
        attemptAt: ago(SWEEP_RETRY_MS + 1000),
        failedSince: '2026-12-01',
      }),
    )
    await start({}).go()
    expect(record()).toEqual({ day: today(), attemptAt: expect.any(String), failedSince: null })
    expect(readFileSync(file(), 'utf8')).not.toContain('failedSince')
  })

  it('reads a record without failedSince as having none', () => {
    expect(readSweepRecord('{"day":"2026-12-01","attemptAt":null}').failedSince).toBeNull()
    expect(readSweepRecord('{"failedSince":3}').failedSince).toBeNull()
    expect(readSweepRecord('nope').failedSince).toBeNull()
  })
})
