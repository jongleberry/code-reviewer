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
    expect(parseExpectedSuggestion({ text: '  x = 1', path: 'a.mts', line: 3 }, 'c')).toEqual({
      text: '  x = 1',
      path: 'a.mts',
      line: 3,
    })
    expect(
      parseExpectedSuggestion({ text: 'x', path: 'a.mts', line: 3, startLine: 2 }, 'c'),
    ).toEqual({ text: 'x', path: 'a.mts', line: 3, startLine: 2 })
  })

  it.each([
    [null],
    ['some'],
    [{}],
    [{ text: '' }],
    [{ text: 1 }],
    [3],
    [{ text: 'x' }],
    [{ text: 'x', path: 'a', line: 0 }],
    [{ text: 'x', path: '', line: 1 }],
    [{ text: 'x', path: 'a', line: 2, startLine: 3 }],
    [{ text: 'x', path: 'a', line: 2, startLine: 'b' }],
  ])('rejects %j', (value) => {
    expect(() => parseExpectedSuggestion(value, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseExpectedSuggestion(value, 'cases[0]')).toThrow(
      /cases\[0\]: expectedSuggestion must be "none"/u,
    )
  })
})

describe('gradeExpectedSuggestion', () => {
  const planted = { text: '  return a - b', path: 'src/a.mts', line: 6 }
  const at = { path: 'src/a.mts', line: 6 }

  it('passes on the exact replacement, ignoring trailing newlines', () => {
    expect(
      gradeExpectedSuggestion(planted, [finding({ suggestion: '  return a - b\n', ...at })]),
    ).toEqual({
      passed: true,
      problems: [],
    })
  })

  it('fails when no finding carries the replacement, or it differs', () => {
    expect(gradeExpectedSuggestion(planted, [finding()]).problems).toEqual([
      'no finding has the planted replacement as its suggestion',
    ])
    expect(
      gradeExpectedSuggestion(planted, [finding({ suggestion: 'return a - b', ...at })]).passed,
    ).toBe(false)
  })

  it('fails when a body or fix holds a suggestion block', () => {
    const grade = gradeExpectedSuggestion(planted, [
      finding({ suggestion: '  return a - b', ...at, body: '```suggestion\nx\n```' }),
      finding({ fix: '```suggestion\ny\n```' }),
    ])
    expect(grade.problems).toEqual([
      'finding 0 has a suggestion block in its body or fix',
      'finding 1 has a suggestion block in its body or fix',
    ])
  })

  it('fails the right text on the wrong path or line, or on widened lines', () => {
    const grade = (extra: object) =>
      gradeExpectedSuggestion(planted, [finding({ suggestion: planted.text, ...extra })])
    expect(grade({ path: 'src/a.mts', line: 7 }).problems).toEqual([
      'the replacement is on src/a.mts:7-7, not src/a.mts:6-6',
    ])
    expect(grade({ path: 'src/b.mts', line: 6 }).passed).toBe(false)
    expect(grade({ ...at, startLine: 4 }).passed).toBe(false)
    expect(grade({}).problems[0]).toContain('no path:?-?')
    expect(grade({ ...at, startLine: 6 }).passed).toBe(true)
  })

  it('fails a finding on the deleted (LEFT) side, where no suggestion block renders', () => {
    const left = finding({ suggestion: planted.text, ...at, side: 'LEFT' })
    expect(gradeExpectedSuggestion(planted, [left]).problems).toEqual([
      'the replacement is on src/a.mts:6-6 (LEFT side), not src/a.mts:6-6',
    ])
    const right = finding({ suggestion: planted.text, ...at, side: 'RIGHT' })
    expect(gradeExpectedSuggestion(planted, [left, right]).passed).toBe(true)
  })

  it('checks a multi-line replacement against startLine and line', () => {
    const multi = { text: 'x', path: 'src/a.mts', line: 6, startLine: 5 }
    const on = (extra: object) =>
      gradeExpectedSuggestion(multi, [finding({ suggestion: 'x', path: 'src/a.mts', ...extra })])
    expect(on({ startLine: 5, line: 6 }).passed).toBe(true)
    expect(on({ line: 6 }).passed).toBe(false)
  })

  it('passes when any one finding has the replacement at the planted place', () => {
    const grade = gradeExpectedSuggestion(planted, [
      finding({ suggestion: planted.text, path: 'src/a.mts', line: 9 }),
      finding({ suggestion: planted.text, ...at }),
    ])
    expect(grade.passed).toBe(true)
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
