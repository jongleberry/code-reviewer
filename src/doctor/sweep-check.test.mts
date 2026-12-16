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

  it('reports only the count for a partial sweep with no earlier failure', () => {
    expect(
      checks({ [FILE]: '{"day":null,"attemptAt":"2026-03-01T00:00:00Z","behind":1}' }),
    ).toMatchObject([
      {
        status: 'warn',
        detail: 'no sweep has succeeded; last attempt 2026-03-01T00:00:00Z partial: 1 PR behind',
      },
    ])
  })

  it('shows the earlier failure date alongside the partial retry count', () => {
    expect(
      checks({
        [FILE]:
          '{"day":"2026-02-26","attemptAt":"2026-02-28T09:00:00Z","failedSince":"2026-02-27","behind":15}',
      }),
    ).toMatchObject([
      {
        status: 'warn',
        detail:
          'last sweep 2026-02-26, before today (UTC); last attempt 2026-02-28T09:00:00Z partial: 15 PRs behind, earlier failure on 2026-02-27',
      },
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

  describe('while a sweep holds its running marker', () => {
    const running = (startedAt: string) => JSON.stringify({ startedAt, pid: 1, token: 't' })
    const record =
      '{"day":"2026-02-27","attemptAt":"2026-03-01T00:00:00Z","failedSince":"2026-03-01"}'

    it('says the attempt made since the marker was taken is in progress, not failed', () => {
      expect(
        checks({ [FILE]: record, 'outcomes-sweep.running': running('2026-02-28T23:59:00Z') }),
      ).toMatchObject([
        {
          status: 'warn',
          detail:
            'last sweep 2026-02-27, before today (UTC); attempt 2026-03-01T00:00:00Z in progress',
        },
      ])
    })

    it('reads an owner that finished before the one now running as failed', () => {
      const first =
        '{"day":"2026-02-27","attemptAt":"2026-02-28T23:59:30Z","failedSince":"2026-02-28"}'
      const found = checks({
        'outcomes-sweep-acme.json': first,
        'outcomes-sweep-widgets.json': record,
        'outcomes-sweep.running': running('2026-02-28T23:59:00Z'),
      })
      expect(found.map((check) => check.detail)).toEqual([
        'last sweep 2026-02-27, before today (UTC); last attempt 2026-02-28T23:59:30Z failed, failing since 2026-02-28',
        'last sweep 2026-02-27, before today (UTC); attempt 2026-03-01T00:00:00Z in progress',
      ])
    })

    it('still names a failure from an earlier day', () => {
      const earlier = record.replace('"failedSince":"2026-03-01"', '"failedSince":"2026-02-28"')
      expect(
        checks({ [FILE]: earlier, 'outcomes-sweep.running': running('2026-02-28T23:59:00Z') }),
      ).toMatchObject([
        {
          detail:
            'last sweep 2026-02-27, before today (UTC); attempt 2026-03-01T00:00:00Z in progress, failing since 2026-02-28',
        },
      ])
    })

    it('reads an attempt from before the marker, or a stale or unreadable marker, as before', () => {
      const failed =
        'last sweep 2026-02-27, before today (UTC); last attempt 2026-03-01T00:00:00Z failed, failing since 2026-03-01'
      for (const marker of [
        running('2026-03-01T00:00:01Z'),
        running('2026-02-28T20:00:00Z'),
        '{',
        '{}',
      ])
        expect(checks({ [FILE]: record, 'outcomes-sweep.running': marker })).toMatchObject([
          { detail: failed },
        ])
    })
  })
})
