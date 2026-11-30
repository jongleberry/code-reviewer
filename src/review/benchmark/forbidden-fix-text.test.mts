import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import { gradeForbiddenFix, parseForbiddenFixText } from './forbidden-fix-text.mts'

describe('parseForbiddenFixText', () => {
  it('returns undefined when absent and the strings when valid', () => {
    expect(parseForbiddenFixText(undefined, 'c')).toBeUndefined()
    expect(parseForbiddenFixText(['expect.poll', 'vi.waitFor'], 'c')).toEqual([
      'expect.poll',
      'vi.waitFor',
    ])
  })

  it.each([[[]], ['expect.poll'], [['']], [[1]], [['a', 'a']]])('rejects %j', (value) => {
    expect(() => parseForbiddenFixText(value, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseForbiddenFixText(value, 'cases[0]')).toThrow(/cases\[0\]: forbiddenFixText/u)
  })
})

describe('gradeForbiddenFix', () => {
  const finding = (extra: object) => ({
    pillar: 'correctness' as const,
    severity: 'medium' as const,
    title: 't',
    body: 'b',
    ...extra,
  })

  it('passes when no fix or suggestion holds a forbidden string', () => {
    expect(gradeForbiddenFix(['expect.poll'], [finding({}), finding({ fix: 'await it' })])).toEqual(
      { passed: true, hits: [] },
    )
  })

  it('reports each string in each field, as a literal substring', () => {
    const grade = gradeForbiddenFix(
      ['expect.poll', 'x.y'],
      [finding({ fix: 'a expect.poll b' }), finding({ suggestion: 'xzy and x.y' })],
    )
    expect(grade.hits).toEqual([
      { finding: 0, field: 'fix', text: 'expect.poll' },
      { finding: 1, field: 'suggestion', text: 'x.y' },
    ])
    expect(grade.passed).toBe(false)
  })
})
