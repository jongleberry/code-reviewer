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

  it('reads an outcome per planted finding, with asks left out as a probe', () => {
    const outcomes = [
      { finding: 0, outcome: 'kept' },
      { finding: 3, outcome: 'dropped' },
    ]
    expect(parseRoundsCheck({ outcomes }, 'c')).toEqual({ roundsCheck: { outcomes } })
    expect(parseRoundsCheck({ asks: true, outcomes }, 'c')).toEqual({
      roundsCheck: { asks: true, outcomes },
    })
  })

  it.each([
    ['a non-object', 'x', 'roundsCheck must be an object'],
    ['an asks that is no boolean', { asks: 'yes' }, 'roundsCheck.asks must be a boolean'],
    ['a check that grades nothing', {}, 'roundsCheck must state asks, outcome or outcomes'],
    [
      'both outcome forms',
      { outcome: 'kept', outcomes: [{ finding: 0, outcome: 'kept' }] },
      'outcome and outcomes are exclusive',
    ],
    [
      'outcomes that are no list',
      { outcomes: 'a' },
      'roundsCheck.outcomes must be a non-empty list',
    ],
    ['no outcomes', { outcomes: [] }, 'roundsCheck.outcomes must be a non-empty list'],
    ['an outcomes entry that is no object', { outcomes: [1] }, 'outcomes[0] must be an object'],
    [
      'an unknown outcomes key',
      { outcomes: [{ finding: 0, outcome: 'kept', why: 1 }] },
      'outcomes[0].why is not a known field',
    ],
    [
      'a finding that is no index',
      { outcomes: [{ finding: -1, outcome: 'kept' }] },
      'outcomes[0].finding must be a non-negative integer',
    ],
    [
      'an unknown outcomes outcome',
      { outcomes: [{ finding: 0, outcome: 'x' }] },
      'outcomes[0].outcome must be kept or dropped',
    ],
    [
      'a finding listed twice',
      {
        outcomes: [
          { finding: 1, outcome: 'kept' },
          { finding: 1, outcome: 'dropped' },
        ],
      },
      'outcomes lists finding 1 twice',
    ],
    ['paths with no asks', { outcome: 'kept', paths: ['a'] }, 'only when asks is true'],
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
