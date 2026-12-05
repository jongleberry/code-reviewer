import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExecError } from '../review/benchmark/exec.mts'
import { classifyFailure } from './claude-classify.mts'
import { describeFailure } from './claude-usage.mts'
import { harnessFailureKind } from './failure-kind.mts'
import { parseReset, usageLimitMessage, usageLimitOf } from './usage-limit.mts'

const RESET = 'Dec 4, 11pm (America/Los_Angeles)'
const EVENT = {
  type: 'result',
  subtype: 'success',
  is_error: true,
  api_error_status: 429,
  api_error_type: 'rate_limit_error',
  api_error: 'usage_limit_reached',
  result: `You've hit your weekly limit · resets ${RESET}`,
  total_cost_usd: 0,
}
const failed = (event: Record<string, unknown>) =>
  new ExecError(`claude exited with 1\n${JSON.stringify(event)}`, 1, JSON.stringify(event), null)

describe('a usage limit result', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-04T18:00:00Z') })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is its own failure kind, with the reset text and time', () => {
    expect(classifyFailure(failed(EVENT))).toEqual({
      kind: 'usage_limit',
      reset: { resetText: RESET, resetsAt: '2026-12-05T07:00:00.000Z' },
    })
  })

  it('is recorded as a harness failure kind', () => {
    const failure = classifyFailure(failed(EVENT))
    expect(harnessFailureKind(failed(EVENT), failure)).toBe('usage_limit')
  })

  it('is decided by the structured api_error, not the status or the text', () => {
    const plain = { ...EVENT, api_error: undefined }
    expect(classifyFailure(failed(plain))).toEqual({ kind: 'rate_limited' })
    const bare = { type: 'result', is_error: true, api_error: 'usage_limit_reached' }
    expect(classifyFailure(failed(bare))).toEqual({ kind: 'usage_limit', reset: {} })
    expect(usageLimitOf({ ...EVENT, is_error: false })).toBeUndefined()
  })

  it('keeps the reset text when it cannot be turned into a time', () => {
    const odd = { ...EVENT, result: 'You hit your limit, resets when Mars rises' }
    expect(classifyFailure(failed(odd))).toEqual({
      kind: 'usage_limit',
      reset: { resetText: 'when Mars rises' },
    })
  })

  it('is described in one plain line with the usage it reported', () => {
    const described = describeFailure(failed({ ...EVENT, total_cost_usd: 0.5 }))
    expect(described.message).toBe(`claude usage limit reached; resets ${RESET}`)
    expect(described.usage?.costUsd).toBe(0.5)
    expect(usageLimitMessage('claude', {})).toBe('claude usage limit reached')
  })
})

describe('parseReset', () => {
  const now = new Date('2026-12-04T18:00:00Z')

  it.each([
    ['Dec 4, 11pm (America/Los_Angeles)', '2026-12-05T07:00:00.000Z'],
    ['Dec 4, 11:30pm (America/Los_Angeles)', '2026-12-05T07:30:00.000Z'],
    ['Dec 5, 12am (UTC)', '2026-12-05T00:00:00.000Z'],
    ['Dec 5, 12pm (UTC)', '2026-12-05T12:00:00.000Z'],
    ['Jan 2, 9am (Asia/Tokyo)', '2027-01-02T00:00:00.000Z'],
    ['Jul 1, 3pm (America/New_York)', '2027-07-01T19:00:00.000Z'],
    ['3pm (UTC)', '2026-12-05T15:00:00.000Z'],
    ['7pm (UTC)', '2026-12-04T19:00:00.000Z'],
    ['7pm (America/Los_Angeles)', '2026-12-05T03:00:00.000Z'],
  ])('reads %s', (text, iso) => {
    expect(parseReset(text, now)).toBe(iso)
  })

  it('reads a time-only reset as the next local time across a daylight-saving change', () => {
    // The clocks in Los Angeles move forward at 2am on Mar 8 2026, so 1:30am on Mar 9 is 08:30Z.
    expect(parseReset('1:30am (America/Los_Angeles)', new Date('2026-03-08T09:40:00Z'))).toBe(
      '2026-03-09T08:30:00.000Z',
    )
  })

  it('reads a time-only reset as the repeated hour when the clocks fall back', () => {
    // 1:30am in Los Angeles happens at 08:30Z and again at 09:30Z on Nov 1 2026.
    expect(parseReset('1:30am (America/Los_Angeles)', new Date('2026-11-01T08:40:00Z'))).toBe(
      '2026-11-01T09:30:00.000Z',
    )
    expect(parseReset('1:30am (America/Los_Angeles)', new Date('2026-11-01T09:40:00Z'))).toBe(
      '2026-11-02T09:30:00.000Z',
    )
  })

  it('reads a time-only reset as the earliest future reading of a repeated local time', () => {
    // 2:30am in Berlin happens at 00:30Z and again at 01:30Z on Oct 25 2026.
    expect(parseReset('2:30am (Europe/Berlin)', new Date('2026-10-25T00:00:00Z'))).toBe(
      '2026-10-25T00:30:00.000Z',
    )
    expect(parseReset('2:30am (Europe/Berlin)', new Date('2026-10-25T00:40:00Z'))).toBe(
      '2026-10-25T01:30:00.000Z',
    )
  })

  it('reads a time the clocks skip over as the instant the earlier offset gives', () => {
    expect(parseReset('2:30am (America/Los_Angeles)', new Date('2026-03-08T08:00:00Z'))).toBe(
      '2026-03-08T10:30:00.000Z',
    )
  })

  it.each([
    'soon',
    'Dec 4, 11pm',
    'Foo 4, 11pm (UTC)',
    'Dec 4, 13pm (UTC)',
    'Dec 4, 11pm (Not/AZone)',
    'Feb 31, 11pm (UTC)',
    'Dec 4, 11:75pm (UTC)',
  ])('does not read %s', (text) => {
    expect(parseReset(text, now)).toBeUndefined()
  })
})
