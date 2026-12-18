import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import { gradeExpectedFlags, parseExpectedFlags, renderExpectedFlags } from './expected-flags.mts'

describe('parseExpectedFlags', () => {
  it('is absent when the case declares none, and reads both lists', () => {
    expect(parseExpectedFlags(undefined, 'c')).toEqual({})
    expect(parseExpectedFlags({ raised: ['irreversible'] }, 'c')).toEqual({
      expectedFlags: { raised: ['irreversible'], absent: [] },
    })
    expect(parseExpectedFlags({ absent: ['irreversible'], raised: ['design'] }, 'c')).toEqual({
      expectedFlags: { raised: ['design'], absent: ['irreversible'] },
    })
  })

  it.each([
    [[], 'must be an object'],
    ['x', 'must be an object'],
    [null, 'must be an object'],
    [{ raised: ['design'], extra: 1 }, 'unknown keys: extra'],
    [{}, 'needs at least one'],
    [{ raised: 'design' }, 'raised must be an array'],
    [{ absent: ['nonsense'] }, 'absent entries must be flag kinds'],
    [{ raised: ['design', 'design'] }, 'raised repeats design'],
    [{ raised: ['design'], absent: ['design'] }, 'design as both raised and absent'],
  ])('rejects %j', (value, message) => {
    expect(() => parseExpectedFlags(value, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseExpectedFlags(value, 'cases[0]')).toThrow(message)
  })
})

describe('gradeExpectedFlags', () => {
  const flag = (kind: 'irreversible' | 'design', action?: 'hold' | 'notify') => ({
    kind,
    concern: 'c',
    ...(action === undefined ? {} : { action }),
  })

  it('passes a raised kind whatever its action, and fails when it is missing', () => {
    const spec = { raised: ['irreversible' as const], absent: [] }
    expect(gradeExpectedFlags(spec, [flag('irreversible', 'notify')])).toEqual({
      passed: true,
      missing: [],
      unwanted: [],
    })
    expect(gradeExpectedFlags(spec, [flag('design')])).toEqual({
      passed: false,
      missing: ['irreversible'],
      unwanted: [],
    })
    expect(gradeExpectedFlags(spec, undefined).passed).toBe(false)
  })

  it('fails an absent kind that the output holds, and passes when none do', () => {
    const spec = { raised: [], absent: ['irreversible' as const] }
    expect(gradeExpectedFlags(spec, [flag('irreversible')])).toEqual({
      passed: false,
      missing: [],
      unwanted: ['irreversible'],
    })
    expect(gradeExpectedFlags(spec, [flag('design')]).passed).toBe(true)
    expect(gradeExpectedFlags(spec, undefined).passed).toBe(true)
  })
})

describe('renderExpectedFlags', () => {
  it('reports the count on its own line and nothing when no case declares flags', () => {
    expect(renderExpectedFlags(0, 0)).toEqual([])
    expect(renderExpectedFlags(2, 3).join('\n')).toContain('Flags as expected: 2 of 3 cases')
  })
})
