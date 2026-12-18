import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import {
  gradeExpectedSuggestion,
  parseExpectedSuggestion,
  renderExpectedSuggestion,
} from './expected-suggestion.mts'
import { renderFixText, summarizeFixText } from './fix-text-fields.mts'

const finding = (extra: object = {}) => ({
  pillar: 'correctness' as const,
  severity: 'medium' as const,
  title: 't',
  body: 'b',
  ...extra,
})

describe('parseExpectedSuggestion', () => {
  it('returns undefined when absent, and accepts "none" or a replacement text', () => {
    expect(parseExpectedSuggestion(undefined, 'c')).toBeUndefined()
    expect(parseExpectedSuggestion('none', 'c')).toBe('none')
    expect(parseExpectedSuggestion({ text: '  x = 1' }, 'c')).toEqual({ text: '  x = 1' })
  })

  it.each([[null], ['some'], [{}], [{ text: '' }], [{ text: 1 }], [3]])('rejects %j', (value) => {
    expect(() => parseExpectedSuggestion(value, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseExpectedSuggestion(value, 'cases[0]')).toThrow(
      /cases\[0\]: expectedSuggestion must be "none"/u,
    )
  })
})

describe('gradeExpectedSuggestion', () => {
  const planted = { text: '  return a - b' }

  it('passes on the exact replacement, ignoring trailing newlines', () => {
    expect(gradeExpectedSuggestion(planted, [finding({ suggestion: '  return a - b\n' })])).toEqual(
      {
        passed: true,
        problems: [],
      },
    )
  })

  it('fails when no finding carries the replacement, or it differs', () => {
    expect(gradeExpectedSuggestion(planted, [finding()]).problems).toEqual([
      'no finding has the planted replacement as its suggestion',
    ])
    expect(gradeExpectedSuggestion(planted, [finding({ suggestion: 'return a - b' })]).passed).toBe(
      false,
    )
  })

  it('fails when a body or fix holds a suggestion block', () => {
    const grade = gradeExpectedSuggestion(planted, [
      finding({ suggestion: '  return a - b', body: '```suggestion\nx\n```' }),
      finding({ fix: '```suggestion\ny\n```' }),
    ])
    expect(grade.problems).toEqual([
      'finding 0 has a suggestion block in its body or fix',
      'finding 1 has a suggestion block in its body or fix',
    ])
  })

  it('wants no suggestion at all for "none"', () => {
    expect(gradeExpectedSuggestion('none', [finding({ fix: 'edit two files' })]).passed).toBe(true)
    expect(gradeExpectedSuggestion('none', [finding({ suggestion: 'x' })]).problems).toEqual([
      'a finding has a suggestion; the fix spans other lines',
    ])
  })
})

describe('renderExpectedSuggestion', () => {
  it('says nothing without a case that states one, and counts otherwise', () => {
    expect(renderExpectedSuggestion(0, 0)).toEqual([])
    expect(renderExpectedSuggestion(1, 2).join('\n')).toContain('Suggestions as expected: 1 of 2')
  })

  it('is part of the fix-text summary', () => {
    const summary = summarizeFixText([
      { suggestion: { passed: true, problems: [] } },
      { suggestion: { passed: false, problems: ['x'] } },
    ])
    expect([summary.suggestion, summary.suggestionPassed]).toEqual([2, 1])
    expect(renderFixText(summary).join('\n')).toContain('Suggestions as expected: 1 of 2')
  })
})
