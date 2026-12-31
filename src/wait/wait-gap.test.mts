import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { parkRequest } from '../review/park-record.mts'
import { createHarness } from './harness.mts'
import {
  REQUESTED,
  failedPoll,
  labelEvent,
  marker as reviewed,
  result,
  setup,
  type Setup,
} from './wait-fake-io.mts'
import { MAX_TRANSIENT_ERRORS, wait } from './wait.mts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-gap-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const HOUR = 60 * 60 * 1000
const ENV = { HOOK_HARNESS_URL: 'https://relay.example/', HOOK_HARNESS_TOKEN: 'hh_test' }

type Stored = { owner: string; sk: string; receivedAt: string; body: Record<string, unknown> }

const skOf = (time: number) => String(time).padStart(15, '0')

/**
 * The relay's reading of `after` (hook-harness 0.11.0), over 24 hours of history: a position older
 * than that is a gap, and with nothing to return the relay echoes the position, expired or not.
 */
function fakeRelay() {
  const stored: Stored[] = []
  const add = (owner: string, id: string, extra: Record<string, unknown>, time = Date.now()) => {
    const receivedAt = new Date(time).toISOString()
    stored.push({
      owner,
      sk: `${skOf(time)}#${id}`,
      receivedAt,
      body: {
        v: 1,
        id,
        receivedAt,
        owner,
        repo: `${owner}/widgets`,
        prs: [4],
        issue: null,
        headSha: null,
        sender: { login: 'dev', type: 'User' },
        ...extra,
      },
    })
  }
  const label = (owner: string, id: string, time?: number) =>
    add(
      owner,
      id,
      { event: 'pull_request', action: 'labeled', label: REQUESTED },
      time ?? Date.now(),
    )
  const reply = (owner: string, id: string, time?: number) =>
    add(
      owner,
      id,
      {
        event: 'pull_request_review_comment',
        action: 'created',
        label: null,
        payload: { comment: { id: 101, in_reply_to_id: 100, user: { login: 'dev' } } },
      },
      time ?? Date.now(),
    )
  const fetch = async (input: string | URL | Request) => {
    const params = new URL(input instanceof Request ? input.url : input).searchParams
    const owner = params.get('owner')
    const after = params.get('after') as string
    const match = /^(\d+)(#[^!]*)?(!?)$/.exec(after) as RegExpExecArray
    const time = Number(match[1])
    const horizon = Date.now() - 24 * HOUR
    const lower =
      match[3] === '!' && time >= horizon
        ? skOf(time) + (match[2] ?? '')
        : skOf(Math.max(time - 60_000, horizon))
    const found = stored.filter((event) => event.owner === owner && event.sk > lower)
    return Response.json({
      events: found.map((event) => event.body),
      cursor: found.at(-1)?.sk ?? after,
      gap: time < horizon,
    })
  }
  return { label, reply, fetch }
}

/** A cursor as it lies on disk, for owners at the given `sk` positions. */
const savedCursor = (positions: Record<string, string>) => {
  const owners = Object.fromEntries(
    Object.entries(positions).map(([owner, sk]) => [owner, { sk, seen: [], times: [] }]),
  )
  const [only, ...rest] = Object.values(owners)
  const data = rest.length === 0 ? { v: 1, ...only } : { v: 2, owners }
  return Buffer.from(JSON.stringify(data)).toString('base64url')
}

const expired = () => `${skOf(Date.now() - 25 * HOUR)}#old!`

function start(
  positions: Record<string, string>,
  options: { keepParked?: boolean } = {},
  github: Pick<Setup, 'labels' | 'reviews'> = { labels: [REQUESTED] },
) {
  const relay = fakeRelay()
  const fake = setup({ calls: [], stateDir: dir, ...github })
  fake.run.harness = createHarness({ env: ENV, fetch: relay.fetch, intervalMs: 5 })
  const owners = Object.keys(positions)
  writeFileSync(join(dir, 'wait-test.cursor'), `${savedCursor(positions)}\n`)
  const go = () =>
    wait({ ...fake.waitOptions, ...options, owners, timeoutSeconds: 0.5 }, fake.deps, fake.run)
  return { ...fake, relay, go }
}

const marker = () => join(dir, 'wait-test.gap')

describe('wait: a gap in the event history', () => {
  it('is reported once for all owners, and the next round waits', async () => {
    const fake = start({ acme: expired(), beta: expired() })
    const first = await fake.go()
    expect(first).toMatchObject({ outcome: 'gap', gap: true, exitCode: 0 })
    expect(readFileSync(join(dir, 'wait-test.cursor'), 'utf8')).toBe(`${first.cursor}\n`)
    expect(await fake.go()).toMatchObject({ outcome: 'timeout', gap: false })
  })

  it('delivers an event that arrives during the sweep', async () => {
    const fake = start({ acme: expired(), beta: expired() })
    expect(await fake.go()).toMatchObject({ outcome: 'gap' })
    fake.relay.label('beta', 'late')
    expect(await fake.go()).toMatchObject({
      outcome: 'work',
      gap: false,
      requests: [{ repo: 'beta/widgets', pr: 4 }],
    })
  })

  it('returns the requests of an owner whose position is still good', async () => {
    const fake = start({ acme: expired(), beta: skOf(Date.now() - HOUR) })
    fake.relay.label('beta', 'unread', Date.now() - HOUR / 2)
    expect(await fake.go()).toMatchObject({
      outcome: 'gap',
      requests: [{ repo: 'beta/widgets', pr: 4 }],
    })
    expect(await fake.go()).toMatchObject({ outcome: 'timeout', gap: false })
  })

  it('runs the replies of an owner whose position is still good', async () => {
    const positions = { acme: expired(), beta: skOf(Date.now() - HOUR) }
    const fake = start(positions, {}, { reviews: [reviewed('Request-Changes')] })
    fake.relay.reply('beta', 'answer', Date.now() - HOUR / 2)
    expect(await fake.go()).toMatchObject({ outcome: 'gap', handled: { applied: 0, noop: 1 } })
    expect(fake.replies).toHaveBeenCalledTimes(1)
  })

  it('is owed to a caller that keeps parked records until it drops the marker', async () => {
    const fake = start({ acme: expired() }, { keepParked: true })
    expect(await fake.go()).toMatchObject({ outcome: 'gap' })
    expect(await fake.go()).toMatchObject({ outcome: 'gap', gap: true, requests: [] })
    rmSync(marker())
    expect(await fake.go()).toMatchObject({ outcome: 'timeout', gap: false })
  })

  it('returns parked work that is due along with a gap still owed', async () => {
    const fake = start({ acme: expired() }, { keepParked: true })
    await fake.go()
    parkRequest(fake.deps.tracker(), { repo: 'acme/widgets', pr: 4 }, new Date(0).toISOString())
    expect(await fake.go()).toMatchObject({
      outcome: 'gap',
      requests: [{ repo: 'acme/widgets', pr: 4 }],
    })
  })

  it('leaves no marker for a caller that sweeps at once', async () => {
    const fake = start({ acme: expired() })
    await fake.go()
    expect(existsSync(marker())).toBe(false)
  })
})

/** A `wait` over polls given one by one. */
function scripted(calls: Setup['calls']) {
  const fake = setup({ calls, stateDir: dir })
  return { ...fake, go: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

describe('wait: a gap among scripted polls', () => {
  const saved = Buffer.from(JSON.stringify({ v: 1, sk: '1', seen: [] })).toString('base64url')

  it('returns a gap without the events of the page that reported it', async () => {
    const fake = scripted([result([labelEvent(4)], { gap: true, cursor: saved })])
    const out = await fake.go()
    expect(out).toMatchObject({ outcome: 'gap', exitCode: 0, gap: true, requests: [] })
    expect(readFileSync(join(dir, 'wait-test.cursor'), 'utf8')).toBe(`${out.cursor}\n`)
    expect(out.cursor).not.toBe(saved)
  })

  it('reports the gap, not an outage, when another owner keeps failing', async () => {
    const fake = scripted([
      ...Array.from({ length: MAX_TRANSIENT_ERRORS - 1 }, () => failedPoll('HTTP 503', 'beta')),
      result([], { gap: true, cursor: saved }),
      failedPoll('HTTP 503', 'beta'),
    ])
    const owners = ['acme', 'beta']
    const out = await wait({ ...fake.waitOptions, owners }, fake.deps, fake.run)
    expect(out).toMatchObject({ outcome: 'gap', gap: true })
  })

  it('hears an owner whose first poll failed before reporting the gap', async () => {
    const fake = scripted([
      failedPoll('HTTP 503', 'beta'),
      result([], { gap: true, cursor: saved }),
      { ...result([], { gap: true, cursor: saved }), owner: 'beta' },
    ])
    const owners = ['acme', 'beta']
    const out = await wait({ ...fake.waitOptions, owners }, fake.deps, fake.run)
    const written = JSON.parse(Buffer.from(out.cursor as string, 'base64url').toString()) as {
      owners: Record<string, { sk: string }>
    }
    expect(Number(written.owners['beta']?.sk)).toBeGreaterThan(1)
  })
})
