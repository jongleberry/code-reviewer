import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { TrackerIo } from '../tracker/types.mts'
import {
  PARK_FALLBACK_MS,
  PARK_MARGIN_MS,
  PARK_MAX_MS,
  activeLimit,
  parkRequest,
  parkUntil,
  parkedRequests,
  takeDueParked,
  writeLimit,
  type UsageLimitRecord,
} from './park-record.mts'
import { writeFileSync, readFileSync, existsSync } from 'node:fs'

const T0 = new Date('2026-12-05T00:00:00.000Z')
const HOUR = 60 * 60 * 1000
let dir: string
let clock: Date

/** A tracker over a real directory, because the parked records are listed from it. */
function store(): TrackerIo {
  return {
    dir,
    read: (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined),
    append: () => undefined,
    write: (path, text) => writeFileSync(path, text),
    now: () => clock,
  }
}

const record = (until: string): UsageLimitRecord => ({
  harness: 'claude',
  resetText: null,
  resetsAt: null,
  until,
  fallback: false,
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'park-record-'))
  clock = T0
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('parkUntil', () => {
  it('is the reset plus the margin', () => {
    const resetsAt = new Date(T0.getTime() + HOUR).toISOString()
    expect(parkUntil(resetsAt, T0)).toEqual({
      until: new Date(T0.getTime() + HOUR + PARK_MARGIN_MS).toISOString(),
      fallback: false,
    })
  })

  it.each([
    ['unknown', null],
    ['unparseable', 'soon'],
    ['already past', new Date(T0.getTime() - HOUR).toISOString()],
    ['further off than a weekly limit', new Date(T0.getTime() + PARK_MAX_MS + 1).toISOString()],
  ])('is the fixed interval when the reset is %s', (_name, resetsAt) => {
    expect(parkUntil(resetsAt, T0)).toEqual({
      until: new Date(T0.getTime() + PARK_FALLBACK_MS).toISOString(),
      fallback: true,
    })
  })
})

describe('the limit record', () => {
  it('is in force until its time, then gone', () => {
    const until = new Date(T0.getTime() + HOUR).toISOString()
    writeLimit(store(), record(until))
    expect(activeLimit(store())?.until).toBe(until)
    clock = new Date(T0.getTime() + HOUR)
    expect(activeLimit(store())).toBeUndefined()
  })

  it('keeps a later time already recorded', () => {
    const later = new Date(T0.getTime() + 2 * HOUR).toISOString()
    writeLimit(store(), record(later))
    writeLimit(store(), record(new Date(T0.getTime() + HOUR).toISOString()))
    expect(activeLimit(store())?.until).toBe(later)
  })

  it('is no limit when it is unreadable', () => {
    writeFileSync(join(dir, 'usage-limit.json'), '{not json')
    expect(activeLimit(store())).toBeUndefined()
  })
})

describe('parked requests', () => {
  const pull = { repo: 'Acme/Widgets', pr: 4 }

  it('are taken once, when their time has passed', () => {
    parkRequest(store(), pull, new Date(T0.getTime() + HOUR).toISOString())
    expect(takeDueParked(store(), ['acme'])).toEqual([])
    clock = new Date(T0.getTime() + HOUR)
    expect(takeDueParked(store(), ['ACME'])).toEqual([pull])
    expect(takeDueParked(store(), ['acme'])).toEqual([])
  })

  it('are listed with their repository as given, and skip a record that cannot be read', () => {
    parkRequest(store(), pull, T0.toISOString())
    writeFileSync(join(dir, 'parked-acme-widgets-5.json'), '{not json')
    expect(parkedRequests(store())).toEqual([{ ...pull, until: T0.toISOString() }])
  })

  it('are none when the state directory does not exist', () => {
    expect(parkedRequests({ ...store(), dir: join(dir, 'missing') })).toEqual([])
  })
})
