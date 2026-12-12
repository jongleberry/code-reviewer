import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { REQUEUE_RECORD_MAX_AGE_MS, takeRequeue, writeRequeue } from '../review/requeue-record.mts'
import {
  REQUESTED,
  APP,
  HEAD,
  marker,
  labelEvent,
  repo,
  result,
  setup,
  type Setup,
} from './wait-fake-io.mts'
import { wait } from './wait.mts'

let dir: string
const PULL = { repo, pr: 4 }
const OLD = 'c'.repeat(40)
const own = () => labelEvent(4, { sender: { login: APP } })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-requeue-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function start(options: Omit<Setup, 'stateDir'>) {
  const fake = setup({ ...options, stateDir: dir })
  return { ...fake, go: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

describe('wait: this reviewer own request label', () => {
  it('is offered once when a requeue was recorded, and the record is consumed', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    writeRequeue(fake.deps.tracker(), PULL, OLD)
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }] })
    expect(takeRequeue(fake.deps.tracker(), PULL)).toBe(false)
  })

  it('consumes the login request before a bot restoration in the same poll', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([labelEvent(4), own()])] })
    writeRequeue(fake.deps.tracker(), PULL, null, 'login')
    expect((await fake.go()).requests).toEqual([{ repo, pr: 4, headSha: HEAD, post: 'hold' }])
  })

  it('keeps the same-head veto for a bot requeue after an unrelated login event', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([labelEvent(4), own()])] })
    writeRequeue(fake.deps.tracker(), PULL, HEAD)
    expect((await fake.go()).requests).toEqual([])
  })

  it('checks the live head for a request from another machine using the same App', async () => {
    const out = await start({
      labels: [REQUESTED],
      calls: [result([{ ...own(), headSha: OLD }])],
    }).go()
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD, post: 'hold' }])
    expect(out.dropped).toEqual({})
  })

  it.each([
    { labels: [], reviews: [], reason: 'no request label' },
    { labels: [REQUESTED], reviews: [marker('Approve')], reason: 'head already handled' },
  ])('rejects an own event without a record for $reason', async ({ labels, reviews, reason }) => {
    const out = await start({ labels, reviews, calls: [result([own()])] }).go()
    expect(out.requests).toEqual([])
    expect(out.dropped).toEqual({ [reason]: 1 })
  })

  it('checks the live request after a local record expires', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    const tracker = fake.deps.tracker()
    const old = { ...tracker, now: () => new Date(Date.now() - REQUEUE_RECORD_MAX_AGE_MS - 60_000) }
    writeRequeue(old, PULL, OLD)
    const out = await fake.go()
    expect(out.dropped).toEqual({})
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD, post: 'hold' }])
    expect(tracker.read(join(tracker.dir, 'requeue-acme-widgets-4.json'))).toBe('')
  })

  it('uses the local record for the newest request when two heads arrive together', async () => {
    const fake = start({
      labels: [REQUESTED],
      calls: [result([{ ...own(), headSha: OLD }, own()])],
    })
    writeRequeue(fake.deps.tracker(), PULL, null, 'login')
    expect((await fake.go()).requests).toEqual([{ repo, pr: 4, headSha: HEAD }])
  })

  it('is dropped again once the record was consumed', async () => {
    const fake = start({
      labels: [REQUESTED],
      calls: [
        result([
          { ...own(), headSha: null },
          { ...own(), headSha: null },
        ]),
      ],
    })
    writeRequeue(fake.deps.tracker(), PULL, undefined)
    const out = await fake.go()
    expect(out.requests).toHaveLength(1)
    expect(out.dropped).toEqual({ 'own label change': 1 })
  })

  it('is dropped when the head is still the one the requeue gave up on', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    writeRequeue(fake.deps.tracker(), PULL, HEAD)
    const out = await fake.go()
    expect(out.dropped).toEqual({ 'own label change': 1 })
  })

  it('is offered when the record names no head, as after a failed follow-up on the live head', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    writeRequeue(fake.deps.tracker(), PULL, undefined)
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }] })
  })
})
