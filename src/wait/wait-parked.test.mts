import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { parkRequest, parkedRequests } from '../review/park-record.mts'
import {
  HEAD,
  REQUESTED,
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
    writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }], cursor: 'saved' })
    expect(fake.harness).not.toHaveBeenCalled()
    expect(parkedRequests(fake.deps.tracker())).toEqual([])
    expect((await fake.go()).requests).toEqual([])
  })

  it('wait for the first poll when there is no saved cursor, so the cursor is saved first', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }], cursor: 'c0' })
    expect(readFileSync(join(dir, 'wait-test.cursor'), 'utf8')).toBe('c0\n')
  })

  it('of another owner stay for that owner', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), { repo: 'other/widgets', pr: 4 }, at(-1000))
    expect(await fake.go()).toMatchObject({ outcome: 'timeout', requests: [] })
    expect(parkedRequests(fake.deps.tracker())).toHaveLength(1)
  })

  it('stay parked before their time, whatever the polls bring', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(HOUR))
    expect(await fake.go()).toMatchObject({ outcome: 'timeout', requests: [] })
  })

  it('are dropped when the request label is gone', async () => {
    const fake = start({ labels: [], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out.requests).toEqual([])
    expect(out.dropped).toEqual({ 'no request label': 1 })
    expect(out.problems.join(' ')).toContain('queued request')
  })

  it('come back with the post mode they were parked with, when it is a hold', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000), 'hold')
    const out = await fake.go()
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD, post: 'hold' }])
  })

  it('come back without a post mode when it was the default or a record has none', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD }])
  })

  it('keep a hold when the request is parked again without one', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000), 'hold')
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    expect((await fake.go()).requests).toMatchObject([{ post: 'hold' }])
  })

  it('are not returned twice when a request event names the same pull request, and keep their hold', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([labelEvent(4)])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000), 'hold')
    const out = await fake.go()
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD, post: 'hold' }])
  })

  it('are not returned twice when a request event names the same pull request, with no hold', async () => {
    const fake = start({ labels: [REQUESTED], calls: [result([labelEvent(4)])] })
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    const out = await fake.go()
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD }])
  })
})

describe('wait with keepParked (dispatch)', () => {
  const keep = (options: Omit<Setup, 'stateDir'>) => {
    const fake = start(options)
    fake.waitOptions.keepParked = true
    return fake
  }

  it('hands a due request back and leaves its record on disk, so a dispatcher killed before any run loses nothing', async () => {
    const fake = keep({ labels: [REQUESTED], calls: [result([])] })
    writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
    parkRequest(fake.deps.tracker(), PULL, at(-1000), 'hold')
    const out = await fake.go()
    expect(out.requests).toEqual([{ repo, pr: 4, headSha: HEAD, post: 'hold' }])
    expect(parkedRequests(fake.deps.tracker())).toMatchObject([{ ...PULL, post: 'hold' }])
  })

  it('keeps the record of a request whose check failed, which is still handed to run', async () => {
    const fake = keep({ labels: [REQUESTED], calls: [result([])] })
    writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    fake.labelIo.labels.mockRejectedValueOnce(new Error('boom'))
    expect((await fake.go()).requests).toHaveLength(1)
    expect(parkedRequests(fake.deps.tracker())).toHaveLength(1)
  })

  it('polls for new events again once dispatch has moved a failed request later', async () => {
    const fake = keep({ labels: [REQUESTED], calls: [result([labelEvent(5)])] })
    writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    expect((await fake.go()).requests).toHaveLength(1)
    expect(fake.harness).not.toHaveBeenCalled()
    parkRequest(fake.deps.tracker(), PULL, at(HOUR))
    expect((await fake.go()).requests).toMatchObject([{ repo, pr: 5 }])
    expect(fake.harness).toHaveBeenCalledTimes(1)
  })

  it('still drops the record of a request that is not handed over', async () => {
    const fake = keep({ labels: [REQUESTED], calls: [result([])], open: false })
    writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
    parkRequest(fake.deps.tracker(), PULL, at(-1000))
    expect((await fake.go()).requests).toEqual([])
    expect(parkedRequests(fake.deps.tracker())).toEqual([])
  })
})

it('offers a busy request on the next wait without replacing its requester', async () => {
  const fake = start({
    labels: [REQUESTED, 'final-review:in-progress'],
    calls: [result([labelEvent(4)]), result([])],
  })
  const busy = await fake.go()
  expect(busy.requests).toEqual([])
  expect(busy.problems).toHaveLength(1)
  expect(busy.problems.join(' ')).toContain('no active check')
  fake.labels.pop()
  expect((await fake.go()).requests).toEqual([{ ...PULL, headSha: HEAD }])
  expect(fake.harness).toHaveBeenCalledTimes(1)
  expect(fake.labelIo.add).not.toHaveBeenCalled()
  expect(fake.labelIo.remove).not.toHaveBeenCalled()
})

it('keeps the record through the GitHub read and leaves an active claim alone', async () => {
  const fake = start({
    labels: [REQUESTED, 'final-review:in-progress'],
    calls: [result([]), result([])],
  })
  fake.checks.runs.push({ id: 1, name: 'Final Code Review', head_sha: HEAD, status: 'in_progress' })
  const store = fake.deps.tracker()
  parkRequest(store, PULL, at(-1000))
  const observed: number[] = []
  fake.labelIo.labels.mockImplementation(async () => {
    observed.push(parkedRequests(store).length)
    return fake.labels
  })
  const out = await fake.go()
  expect(observed).toEqual([1, 1])
  expect(out.problems).toEqual([])
  expect(out.requests).toEqual([])
  expect(parkedRequests(store)).toHaveLength(1)
})

it('does not clear a replacement parked while checking the request', async () => {
  const fake = start({ labels: [REQUESTED], calls: [result([])] })
  const store = fake.deps.tracker()
  parkRequest(store, PULL, at(-1000))
  fake.labelIo.labels.mockImplementationOnce(async () => {
    parkRequest(store, PULL, at(HOUR), 'hold')
    return []
  })
  expect((await fake.go()).requests).toEqual([])
  expect(parkedRequests(store)).toMatchObject([{ ...PULL, post: 'hold' }])
})

it('hands an unreadable parked request to run once, then polls for other work', async () => {
  const fake = start({ labels: [REQUESTED], calls: [result([labelEvent(5)])] })
  writeFileSync(join(dir, 'wait-test.cursor'), 'saved\n')
  parkRequest(fake.deps.tracker(), PULL, at(-1000), 'hold')
  fake.run.isReviewable = async ({ pr }) => {
    if (pr === PULL.pr) throw new Error('unavailable')
    return true
  }
  const first = await fake.go()
  expect(first.requests).toEqual([{ ...PULL, headSha: null, post: 'hold' }])
  expect(first.problems).toHaveLength(1)
  expect((await fake.go()).requests).toEqual([{ repo, pr: 5, headSha: HEAD }])
})

it('keeps a parked hold when the claim clears between polls with a duplicate event', async () => {
  const fake = start({ labels: [REQUESTED], calls: [result([labelEvent(4)]), result([])] })
  fake.labelIo.labels.mockResolvedValueOnce([REQUESTED, 'final-review:in-progress'])
  parkRequest(fake.deps.tracker(), PULL, at(-1000), 'hold')
  expect((await fake.go()).requests).toEqual([{ ...PULL, headSha: HEAD, post: 'hold' }])
  expect(parkedRequests(fake.deps.tracker())).toEqual([])
})

it('reports an inactive claim even when a completed review covers the head', async () => {
  const labels = [REQUESTED, 'final-review:in-progress']
  const fake = start({ labels, reviews: [marker('Approve')], calls: [result([labelEvent(4)])] })
  const out = await fake.go()
  expect(out.requests).toEqual([])
  expect(out.problems.join(' ')).toContain('no active check')
  expect(fake.labels).toEqual(labels)
})
