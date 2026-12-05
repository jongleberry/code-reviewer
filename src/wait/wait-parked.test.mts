import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { parkRequest } from '../review/park-record.mts'
import { REQUESTED, repo, result, setup, type Setup } from './wait-fake-io.mts'
import { wait } from './wait.mts'

let dir: string
const PULL = { repo, pr: 4 }
const HOUR = 60 * 60 * 1000

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-parked-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function start(options: Omit<Setup, 'stateDir'>) {
  const fake = setup({ ...options, stateDir: dir })
  return { ...fake, go: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

const at = (offset: number) => new Date(Date.now() + offset).toISOString()

describe('wait: requests parked for a usage limit', () => {
  it('are handed back before any poll once their time has passed, and only once', async () => {
    const fake = start({ labels: [REQUESTED], calls: [] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }] })
    expect(fake.harness).not.toHaveBeenCalled()
    expect((await fake.go()).requests).toEqual([])
  })

  it('stay parked before their time, whatever the polls bring', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(HOUR))
    expect(await fake.go()).toMatchObject({ outcome: 'timeout', requests: [] })
  })

  it('are dropped when the request label is gone', async () => {
    const fake = start({ labels: [], calls: [] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out.requests).toEqual([])
    expect(out.dropped).toEqual({ 'no request label': 1 })
  })
})
