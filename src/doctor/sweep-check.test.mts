import { describe, expect, it } from 'vitest'

import { fakeIo } from './doctor-fake-io.mts'
import { sweepChecks } from './sweep-check.mts'

const state = '/state/code-reviewer'

function checks(files: Record<string, string>) {
  const { io } = fakeIo({
    dirs: { [state]: Object.keys(files) },
    files: Object.fromEntries(
      Object.entries(files).map(([name, text]) => [`${state}/${name}`, text]),
    ),
  })
  return sweepChecks({ io, flags: { offline: true } })
}

const FILE = 'outcomes-sweep-acme.json'

describe('sweepChecks', () => {
  it('has no check when wait never recorded a sweep', () => {
    expect(checks({})).toEqual([])
  })

  it('is ok when the last sweep is today (UTC)', () => {
    expect(checks({ [FILE]: '{"day":"2026-03-01","attemptAt":null}' })).toMatchObject([
      { name: 'outcomes-sweep:acme', status: 'ok', detail: 'last sweep 2026-03-01' },
    ])
  })

  it('says the last attempt failed when it came after the last successful day ended', () => {
    expect(
      checks({ [FILE]: '{"day":"2026-02-27","attemptAt":"2026-02-28T09:00:00Z"}' }),
    ).toMatchObject([
      {
        status: 'warn',
        detail:
          'last sweep 2026-02-27, before today (UTC); last attempt 2026-02-28T09:00:00Z failed',
      },
    ])
  })

  it('says it was not attempted since when the last attempt fell within the successful day', () => {
    expect(
      checks({ [FILE]: '{"day":"2026-02-27","attemptAt":"2026-02-27T23:59:59Z"}' }),
    ).toMatchObject([
      { status: 'warn', detail: 'last sweep 2026-02-27, before today (UTC); not attempted since' },
    ])
    expect(checks({ [FILE]: '{"day":"2026-02-27","attemptAt":null}' })).toMatchObject([
      { status: 'warn', detail: 'last sweep 2026-02-27, before today (UTC); not attempted since' },
    ])
  })

  it('says the last attempt failed when no sweep has succeeded and one was tried', () => {
    expect(checks({ [FILE]: '{"day":null,"attemptAt":"2026-03-01T00:00:00Z"}' })).toMatchObject([
      {
        status: 'warn',
        detail: 'no sweep has succeeded; last attempt 2026-03-01T00:00:00Z failed',
      },
    ])
  })

  it('says it was never attempted when there is no record of a success or an attempt', () => {
    expect(checks({ [FILE]: '{"day":null,"attemptAt":null}' })).toMatchObject([
      { status: 'warn', detail: 'no sweep has succeeded; never attempted' },
    ])
  })

  it('says since which day attempts have failed when the record has it', () => {
    expect(
      checks({
        [FILE]: '{"day":null,"attemptAt":"2026-03-01T00:00:00Z","failedSince":"2026-02-27"}',
      }),
    ).toMatchObject([
      {
        status: 'warn',
        detail:
          'no sweep has succeeded; last attempt 2026-03-01T00:00:00Z failed, failing since 2026-02-27',
      },
    ])
  })
})
