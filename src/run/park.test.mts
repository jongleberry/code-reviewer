import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { PARK_FALLBACK_MS, PARK_MARGIN_MS, dueParked } from '../review/park-record.mts'
import { PULL, runWith, setup, type Fake } from './harness.mts'
import type { RunLine } from './output.mts'

const T0 = new Date('2026-12-05T00:00:00.000Z')
const RESETS_AT = '2026-12-05T07:00:00.000Z'
const UNTIL = new Date(Date.parse(RESETS_AT) + PARK_MARGIN_MS).toISOString()
const REASON = 'Skill selection failed, so no review was run: claude usage limit reached'
const step = (usageLimit: object) => ({
  step: 'selection',
  harness: 'claude',
  failure: 'usage_limit',
  usageLimit,
})
const KNOWN = step({ resetText: 'Dec 4, 11pm (America/Los_Angeles)', resetsAt: RESETS_AT })
const UNKNOWN = step({})

const PULLED = { repo: 'acme/widgets', pr: 4 }
let root: string
let stdout: string[]
let clock: Date

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-park-'))
  mkdirSync(join(root, 'tmp'))
  stdout = []
  clock = T0
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
  vi.mocked(reviewCommand).mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

/** A run on a clock the test moves. */
function fakeWith(failedSteps: unknown[] | undefined) {
  const fake = setup(
    root,
    { labels: ['final-review:requested'] },
    failedSteps === undefined
      ? { ok: false, error: 'boom' }
      : { ok: false, error: REASON, failedSteps },
  )
  const tracker = fake.deps.tracker()
  fake.deps.tracker.mockReturnValue({ ...tracker, now: () => clock })
  return fake
}

async function run(fake: Fake, values = PULL) {
  const before = stdout.length
  const { code, lines } = await runWith(fake, stdout, values)
  return { code, line: lines[before] as RunLine }
}

describe('a review a usage limit stopped', () => {
  it('parks the request until the reset plus the margin and puts the request label back', async () => {
    const fake = fakeWith([KNOWN])
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.parkedUntil).toBe(UNTIL)
    expect(line.problems).toEqual([])
    expect(fake.labels).toContain('final-review:requested')
    expect(fake.labels).not.toContain('final-review:in-progress')
  })

  it('falls back to the fixed interval and says so when the reset is unknown', async () => {
    const fake = fakeWith([UNKNOWN])
    const { line } = await run(fake)
    expect(line.parkedUntil).toBe(new Date(T0.getTime() + PARK_FALLBACK_MS).toISOString())
    expect(line.problems).toHaveLength(1)
    expect(line.problems[0]).toContain('unknown')
  })

  it('reports a request label that could not be put back, and still parks', async () => {
    const fake = fakeWith([KNOWN])
    fake.labelIo.add.mockImplementation(async (names) => {
      if (names.includes('final-review:requested')) throw new Error('GitHub is down')
    })
    const { line } = await run(fake)
    expect(line.parkedUntil).toBe(UNTIL)
    expect(line.problems.some((problem) => problem.includes('GitHub is down'))).toBe(true)
  })

  it('reports a request label that could not be put back for a reason that is not an Error', async () => {
    const fake = fakeWith([KNOWN])
    fake.labelIo.add.mockImplementation(async (names) => {
      if (names.includes('final-review:requested')) throw 'denied'
    })
    const { line } = await run(fake)
    expect(line.problems.some((problem) => problem.includes('denied'))).toBe(true)
  })

  it('does not park a failure that is not a usage limit', async () => {
    const fake = fakeWith(undefined)
    const { code, line } = await run(fake)
    expect(code).toBe(13)
    expect(line.parkedUntil).toBeNull()
    expect(fake.labels).not.toContain('final-review:requested')
    expect(existsSync(join(root, 'state', 'usage-limit.json'))).toBe(false)
  })
})

describe('a request that arrives while the limit is in force', () => {
  it('is parked without a model call, and runs once the time has passed', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake)
    expect(reviewCommand).toHaveBeenCalledTimes(1)

    clock = new Date(Date.parse(UNTIL) - 1)
    const parked = await run(fake)
    expect(parked.code).toBe(11)
    expect(parked.line).toMatchObject({
      outcome: 'noop',
      parkedUntil: UNTIL,
      usageLimit: { harness: 'claude', resetsAt: RESETS_AT },
    })
    expect(reviewCommand).toHaveBeenCalledTimes(1)
    expect(fake.labels).toContain('final-review:requested')

    clock = new Date(Date.parse(UNTIL))
    await run(fake)
    expect(reviewCommand).toHaveBeenCalledTimes(2)
  })

  it('is parked for the fallback interval when the reset was unknown', async () => {
    const fake = fakeWith([UNKNOWN])
    await run(fake)
    const parked = await run(fake)
    expect(parked.line.parkedUntil).toBe(new Date(T0.getTime() + PARK_FALLBACK_MS).toISOString())
    expect(parked.line.reason).not.toContain('resets')
    expect(reviewCommand).toHaveBeenCalledTimes(1)
  })

  it('gets the request label when a hand-run request had none, so wait can hand it back', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake)
    fake.labels.splice(0, fake.labels.length)
    const parked = await run(fake)
    expect(parked.line.problems).toEqual([])
    expect(fake.labels).toEqual(['final-review:requested'])
  })

  it('reports a request label it could not put on', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake)
    fake.labels.splice(0, fake.labels.length)
    fake.labelIo.add.mockRejectedValueOnce(new Error('GitHub is down'))
    const parked = await run(fake)
    expect(parked.line.parkedUntil).toBe(UNTIL)
    expect(parked.line.problems[0]).toContain('GitHub is down')
  })

  it('keeps --post hold in the parked record when the gate parks it', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake)
    await run(fake, { ...PULL, post: 'hold' })
    clock = new Date(Date.parse(UNTIL))
    expect(dueParked(fake.deps.tracker(), ['acme'])).toMatchObject([{ ...PULLED, post: 'hold' }])
  })

  it('keeps --post hold in the parked record when the failed run parks it', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake, { ...PULL, post: 'hold' })
    clock = new Date(Date.parse(UNTIL))
    expect(dueParked(fake.deps.tracker(), ['acme'])).toMatchObject([{ ...PULLED, post: 'hold' }])
  })

  it('stores nothing extra for the default post mode', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake)
    clock = new Date(Date.parse(UNTIL))
    const due = dueParked(fake.deps.tracker(), ['acme'])
    expect(due).toMatchObject([PULLED])
    expect(due[0]).not.toHaveProperty('post')
  })

  it('runs under --force', async () => {
    const fake = fakeWith([KNOWN])
    await run(fake)
    await run(fake, { ...PULL, force: true })
    expect(reviewCommand).toHaveBeenCalledTimes(2)
  })
})
