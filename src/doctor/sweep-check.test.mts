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

  it('warns with the date when the last sweep is older than a day', () => {
    expect(checks({ [FILE]: '{"day":"2026-02-27","attemptAt":null}' })).toMatchObject([
      { status: 'warn', detail: 'last sweep 2026-02-27, before today (UTC)' },
    ])
  })

  it('warns when no sweep has succeeded', () => {
    expect(checks({ [FILE]: '{"day":null,"attemptAt":"2026-03-01T00:00:00Z"}' })).toMatchObject([
      { status: 'warn', detail: 'no sweep has succeeded' },
    ])
  })
})
