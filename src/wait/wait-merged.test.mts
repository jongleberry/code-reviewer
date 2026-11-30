import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  HEAD,
  REQUESTED,
  labelEvent,
  marker,
  repo,
  result,
  setup,
  type Setup,
} from './wait-fake-io.mts'
import { wait } from './wait.mts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-merged-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function start(options: Omit<Setup, 'stateDir'>) {
  const fake = setup({ ...options, stateDir: dir })
  return { ...fake, go: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

describe('wait: a merged pull request', () => {
  it('keeps a merged pull request that still carries the request label', async () => {
    const fake = start({
      labels: [REQUESTED],
      open: false,
      merged: true,
      calls: [result([labelEvent(4)])],
    })
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4, headSha: HEAD }] })
  })

  it('drops a merged pull request whose merged head was reviewed', async () => {
    const fake = start({
      labels: [REQUESTED],
      open: false,
      merged: true,
      reviews: [marker('Approve')],
      calls: [result([labelEvent(4)])],
    })
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'timeout', requests: [] })
    expect(out.dropped['head already handled']).toBe(1)
  })
})
