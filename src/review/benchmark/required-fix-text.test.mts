import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import { gradeRequiredFix, parseRequiredFixText, renderRequiredFix } from './required-fix-text.mts'

describe('parseRequiredFixText', () => {
  it('returns undefined when absent and the strings when valid', () => {
    expect(parseRequiredFixText(undefined, 'c')).toBeUndefined()
    expect(parseRequiredFixText(['lint rule', 'ast-grep'], 'c')).toEqual(['lint rule', 'ast-grep'])
  })

  it.each([[[]], ['lint rule'], [['']], [[1]], [['a', 'a']]])('rejects %j', (value) => {
    expect(() => parseRequiredFixText(value, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseRequiredFixText(value, 'cases[0]')).toThrow(/cases\[0\]: requiredFixText/u)
  })
})

describe('gradeRequiredFix', () => {
  const finding = (extra: object) => ({
    pillar: 'correctness' as const,
    severity: 'medium' as const,
    title: 't',
    body: 'b',
    ...extra,
  })

  it('fails when no fix, suggestion or prevent holds a required string', () => {
    expect(
      gradeRequiredFix(
        ['lint rule', 'oxlint'],
        [finding({ body: 'add a lint rule' }), finding({ fix: 'await it' })],
      ),
    ).toEqual({ passed: false, matches: [] })
  })

  it('passes on any one string in any of the three fields, ignoring case', () => {
    const grade = gradeRequiredFix(
      ['lint rule', 'oxlint'],
      [
        finding({ fix: 'Add an OxLint rule' }),
        finding({ suggestion: 'x' }),
        finding({ prevent: 'a lint rule for forEach' }),
      ],
    )
    expect(grade).toEqual({
      passed: true,
      matches: [
        { finding: 0, field: 'fix' },
        { finding: 2, field: 'prevent' },
      ],
    })
  })
})

describe('renderRequiredFix', () => {
  it('says nothing without a case that lists required text, and counts otherwise', () => {
    expect(renderRequiredFix(0, 0)).toEqual([])
    expect(renderRequiredFix(1, 2).join('\n')).toContain(
      'Fixes with the required text: 1 of 2 cases',
    )
  })
})
