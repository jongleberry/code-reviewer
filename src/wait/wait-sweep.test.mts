import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { REQUESTED, labelEvent, result, setup } from './wait-fake-io.mts'
import { SWEEP_RETRY_MS, readSweepRecord, sweepFile, type Sweep } from './sweep.mts'
import { wait } from './wait.mts'

let dir: string
const today = () => new Date().toISOString().slice(0, 10)
const file = () => sweepFile(dir, 'acme')
const record = () => readSweepRecord(readFileSync(file(), 'utf8'))
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-sweep-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function start(sweep: Partial<Sweep> | undefined, calls = [result([])], graceMs?: number) {
  const fake = setup({ calls, stateDir: dir, labels: [REQUESTED] })
  const owner = vi.fn(sweep?.owner ?? (async () => undefined))
  const digest = vi.fn(sweep?.digest ?? (() => undefined))
  if (sweep !== undefined) fake.run.sweep = { owner, digest }
  const options =
    graceMs === undefined ? fake.waitOptions : { ...fake.waitOptions, sweepGraceMs: graceMs }
  return { owner, digest, go: () => wait(options, fake.deps, fake.run) }
}

describe('wait: the daily outcomes sweep', () => {
  it('runs once when the last success is before today, records the day, and runs no more that day', async () => {
    writeFileSync(file(), JSON.stringify({ day: '2020-01-01', attemptAt: yesterday() }))
    const first = start({})
    const out = await first.go()
    expect(first.owner).toHaveBeenCalledExactlyOnceWith('acme')
    expect(first.digest).toHaveBeenCalledOnce()
    expect(record().day).toBe(today())
    expect(out.problems).toEqual([])

    const second = start({})
    await second.go()
    expect(second.owner).not.toHaveBeenCalled()
    expect(second.digest).not.toHaveBeenCalled()
  })

  it('runs on a machine with no record yet', async () => {
    const run = start({})
    await run.go()
    expect(run.owner).toHaveBeenCalledOnce()
    expect(record().day).toBe(today())
  })

  it('is skipped, writing nothing, when no sweep is configured', async () => {
    const out = await start(undefined).go()
    expect(out.problems).toEqual([])
    expect(existsSync(file())).toBe(false)
  })

  it('reports a failing sweep in problems, still returns the work, and does not retry on the next poll', async () => {
    const failing = start(
      {
        owner: async () => {
          throw new Error('rate limited')
        },
      },
      [result([labelEvent(4)])],
    )
    const out = await failing.go()
    expect(out.outcome).toBe('work')
    expect(out.requests).toHaveLength(1)
    expect(out.problems).toEqual(['outcomes sweep for acme failed: rate limited'])
    expect(failing.digest).not.toHaveBeenCalled()
    expect(record().day).toBeNull()

    const again = start({})
    await again.go()
    expect(again.owner).not.toHaveBeenCalled()
  })

  it('retries a failed sweep once an hour has passed', async () => {
    const old = new Date(Date.now() - SWEEP_RETRY_MS - 1000).toISOString()
    writeFileSync(file(), JSON.stringify({ day: null, attemptAt: old }))
    const run = start({})
    await run.go()
    expect(run.owner).toHaveBeenCalledOnce()
    expect(record().day).toBe(today())
  })

  it('does not start while another wait has just started one', async () => {
    writeFileSync(file(), JSON.stringify({ day: null, attemptAt: new Date().toISOString() }))
    const run = start({})
    await run.go()
    expect(run.owner).not.toHaveBeenCalled()
  })

  it('records no success when the digest fails', async () => {
    const run = start({
      digest: () => {
        throw new Error('disk full')
      },
    })
    const out = await run.go()
    expect(out.problems).toEqual(['outcomes digest failed: disk full'])
    expect(record().day).toBeNull()
  })

  it('stops holding the line for a sweep still running after the grace period', async () => {
    const run = start({ owner: () => new Promise<void>(() => undefined) }, [result([])], 5)
    const out = await run.go()
    expect(out.timedOut).toBe(true)
    expect(out.problems).toEqual([
      'outcomes sweep still running after 0s; it is retried in an hour',
    ])
    expect(record().day).toBeNull()
  })
})
