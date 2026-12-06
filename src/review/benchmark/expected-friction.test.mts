import { describe, expect, it } from 'vitest'

import { parseEvalCases } from './cases.mts'
import { expectedFrictionFor, parseExpectedFriction } from './expected-friction.mts'

const base = {
  repo: 'acme/widgets',
  pr: 1,
  title: 't',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'negative',
  expected: [],
}

describe('parseExpectedFriction', () => {
  it('reads none and a pillar with its kinds, and nothing when absent', () => {
    expect(parseExpectedFriction(undefined, 'w')).toEqual({})
    expect(parseExpectedFriction('none', 'w')).toEqual({ expectedFriction: 'none' })
    expect(parseExpectedFriction({ pillar: 'rules', kinds: ['rule-conflict'] }, 'w')).toEqual({
      expectedFriction: { pillar: 'rules', kinds: ['rule-conflict'] },
    })
  })

  it.each([
    'some',
    null,
    {},
    { pillar: 'rules' },
    { pillar: 'rules', kinds: [] },
    { pillar: 'rules', kinds: ['slow'] },
    { pillar: 'nope', kinds: ['other'] },
  ])('refuses %j', (value) => {
    expect(() => parseExpectedFriction(value, 'cases.json')).toThrow(
      'cases.json: expectedFriction must be "none" or { pillar, kinds }',
    )
  })

  it('is read on a case', () => {
    const [item] = parseEvalCases([{ ...base, id: 'c', expectedFriction: 'none' }])
    expect(item?.expectedFriction).toBe('none')
  })
})

describe('expectedFrictionFor', () => {
  const [positive] = parseEvalCases([
    {
      ...base,
      id: 'p',
      kind: 'positive',
      expected: [{ pillar: 'correctness', severity: 'high', path: null, lines: null, claim: 'c' }],
      expectedFriction: 'none',
    },
  ])

  it('grades none only on the pillars the case applies to', () => {
    expect(expectedFrictionFor(positive as never, 'correctness')).toBe('none')
    expect(expectedFrictionFor(positive as never, 'security')).toBeUndefined()
  })
})
