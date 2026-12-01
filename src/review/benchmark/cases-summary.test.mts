import { describe, expect, it } from 'vitest'

import { parseEvalCases } from './cases.mts'

const negative = (overrides: Record<string, unknown> = {}) => ({
  id: 'n1',
  repo: 'acme/widgets',
  pr: 3,
  title: 'Title',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'negative',
  expected: [],
  ...overrides,
})

describe('expectedSummary', () => {
  it('is carried on the case and left off when absent', () => {
    const [withClaims, without] = parseEvalCases([
      negative({ expectedSummary: { must: ['a'], mustNot: ['b'] } }),
      negative({ id: 'n2' }),
    ])
    expect(withClaims?.expectedSummary).toEqual({ must: ['a'], mustNot: ['b'] })
    expect(without).not.toHaveProperty('expectedSummary')
  })

  it('rejects an unknown key or a wrong type with the case position', () => {
    expect(() =>
      parseEvalCases([negative({ expectedSummary: { must: ['a'], nope: [] } })]),
    ).toThrow('cases[0]: expectedSummary has unknown keys: nope')
    expect(() => parseEvalCases([negative({ expectedSummary: { must: 'a' } })])).toThrow(
      'expectedSummary.must must be an array',
    )
  })
})
