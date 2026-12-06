import { describe, expect, it } from 'vitest'

import { parseRoundsCheck } from './follow-up-rounds-check.mts'

describe('parseRoundsCheck', () => {
  it('is absent for a case with no roundsCheck', () => {
    expect(parseRoundsCheck(undefined, 'c')).toEqual({})
  })

  it('reads asks, the expected paths and the outcome', () => {
    expect(parseRoundsCheck({ asks: true, paths: ['src/a.mts'], outcome: 'kept' }, 'c')).toEqual({
      roundsCheck: { asks: true, paths: ['src/a.mts'], outcome: 'kept' },
    })
    expect(parseRoundsCheck({ asks: false }, 'c')).toEqual({ roundsCheck: { asks: false } })
  })

  it.each([
    ['a non-object', 'x', 'roundsCheck must be an object'],
    ['a missing asks', {}, 'roundsCheck.asks must be a boolean'],
    ['an unknown key', { asks: true, ask: 1 }, 'roundsCheck.ask is not a known field'],
    ['paths that are no list', { asks: true, paths: 'a' }, 'roundsCheck.paths must be a list'],
    ['an empty path', { asks: true, paths: [''] }, 'roundsCheck.paths must list non-empty paths'],
    ['no paths', { asks: true, paths: [] }, 'roundsCheck.paths must list non-empty paths'],
    ['paths on a case that asks nothing', { asks: false, paths: ['a'] }, 'only when asks is true'],
    ['an unknown outcome', { asks: true, outcome: 'merged' }, 'outcome must be kept or dropped'],
  ])('rejects %s', (_name, raw, message) => {
    expect(() => parseRoundsCheck(raw, 'c')).toThrow(message)
  })
})
