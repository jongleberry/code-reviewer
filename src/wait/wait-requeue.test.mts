import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { claimReview, DEFAULT_LABELS } from '../review/index.mts'
import { fakeIo } from '../review/labels-fake-io.mts'
import {
  REQUEUE_RECORD_MAX_AGE_MS,
  takeRequeue,
  writeRequeue,
  claimRetryWriter,
} from '../review/requeue-record.mts'
import {
  REQUESTED,
  APP,
  HEAD,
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
  it('accepts the restored request even when the event arrives during the label add', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    const io = fakeIo([REQUESTED])
    io.labels = async () => [REQUESTED]
    const add = io.add.bind(io)
    let event: Awaited<ReturnType<typeof fake.go>> | undefined
    io.add = async (names) => {
      await add(names)
      if (names.includes(REQUESTED)) event = await fake.go()
    }
    const outcome = await claimReview(io, DEFAULT_LABELS, {
      recordRetry: claimRetryWriter(fake.deps, PULL),
    })
    expect(outcome).toMatchObject({ reason: 'claim lost' })
    expect(event).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }] })
    expect(takeRequeue(fake.deps.tracker(), PULL)).toBe(false)
  })

  it('restores the request for queue recovery if the tracker write fails', async () => {
    const io = fakeIo([REQUESTED])
    io.labels = async () => [REQUESTED]
    const failure = new Error('tracker unavailable')
    await expect(
      claimReview(io, DEFAULT_LABELS, {
        recordRetry: () => {
          throw failure
        },
      }),
    ).rejects.toBe(failure)
    expect([...io.set]).toEqual([REQUESTED])
  })

  it('withdraws the record without retrying an unsuccessful restore', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    const io = fakeIo([REQUESTED])
    io.labels = async () => [REQUESTED]
    const add = io.add.bind(io)
    const failure = new Error('restore failed')
    let attempts = 0
    io.add = async (names) => {
      if (names.includes(REQUESTED) && ++attempts === 1) throw failure
      await add(names)
    }
    await expect(
      claimReview(io, DEFAULT_LABELS, {
        recordRetry: claimRetryWriter(fake.deps, PULL),
      }),
    ).rejects.toBe(failure)
    expect(attempts).toBe(1)
    expect(takeRequeue(fake.deps.tracker(), PULL)).toBe(false)
  })

  it('is offered once when a requeue was recorded, and the record is consumed', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    writeRequeue(fake.deps.tracker(), PULL, OLD)
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }] })
    expect(takeRequeue(fake.deps.tracker(), PULL)).toBe(false)
  })

  it('is dropped without a record', async () => {
    const out = await start({ labels: [REQUESTED], calls: [result([own()])] }).go()
    expect(out).toMatchObject({ outcome: 'timeout', requests: [] })
    expect(out.dropped).toEqual({ 'own label change': 1 })
  })

  it('is dropped when the record is older than an hour, and the record is deleted', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own()])] })
    const tracker = fake.deps.tracker()
    const old = { ...tracker, now: () => new Date(Date.now() - REQUEUE_RECORD_MAX_AGE_MS - 60_000) }
    writeRequeue(old, PULL, OLD)
    const out = await fake.go()
    expect(out.dropped).toEqual({ 'own label change': 1 })
    expect(out.requests).toEqual([])
    expect(tracker.read(join(tracker.dir, 'requeue-acme-widgets-4.json'))).toBe('')
  })

  it('is dropped again once the record was consumed', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([own(), own()])] })
    writeRequeue(fake.deps.tracker(), PULL, undefined)
    const out = await fake.go()
    expect(out.requests).toHaveLength(1)
    expect(out.dropped).toEqual({ 'own label change': 1 })
  })

  it('does not open the way for another pull request', async () => {
    const fake = start({
      labels: [REQUESTED],
      calls: [result([labelEvent(5, { sender: { login: APP } })])],
    })
    writeRequeue(fake.deps.tracker(), PULL, undefined)
    const out = await fake.go()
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
