import { describe, expect, it, vi } from 'vitest'

import { ReviewError } from '../finding.mts'
import {
  buildSummaryJudgePrompt,
  judgeSummary,
  parseExpectedSummary,
  parseSummaryVerdict,
  renderSummaryClaims,
  renderSummaryText,
  summaryJudgeRequest,
} from './expected-summary.mts'
import type { VerifierOutput } from './verifier-run.mts'

const spec = { must: ['A stated', 'B stated'], mustNot: ['C claimed'] }

const output: VerifierOutput = {
  summary: 'The change drops a copy.',
  findings: [],
  questions: [{ question: 'Is it ok?', askOf: 'author', why: 'because' }],
  flags: [{ kind: 'design', concern: 'Confirm the layout.', where: 'a.mts:3' }],
  sources: [],
}

describe('parseExpectedSummary', () => {
  it('is absent when the case declares none, and reads both lists', () => {
    expect(parseExpectedSummary(undefined, 'c')).toEqual({})
    expect(parseExpectedSummary({ must: ['a'], mustNot: ['b'] }, 'c')).toEqual({
      expectedSummary: { must: ['a'], mustNot: ['b'] },
    })
    expect(parseExpectedSummary({ mustNot: ['b'] }, 'c')).toEqual({
      expectedSummary: { must: [], mustNot: ['b'] },
    })
  })

  it.each([
    [[], 'must be an object'],
    ['x', 'must be an object'],
    [null, 'must be an object'],
    [{ must: ['a'], extra: 1 }, 'unknown keys: extra'],
    [{}, 'needs at least one'],
    [{ must: 'a' }, 'must must be an array'],
    [{ mustNot: [1] }, 'mustNot entries must be non-empty strings'],
    [{ must: [' '] }, 'must entries must be non-empty strings'],
    [{ must: ['a', 'a'] }, 'must repeats a'],
  ])('rejects %j', (value, message) => {
    expect(() => parseExpectedSummary(value, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseExpectedSummary(value, 'cases[0]')).toThrow(message)
  })
})

describe('summary prompt', () => {
  it('numbers the statements and passes the summary, flags and questions as data', () => {
    const prompt = buildSummaryJudgePrompt(spec, output)
    expect(prompt).toContain('[M0] A stated\n[M1] B stated')
    expect(prompt).toContain('[N0] C claimed')
    expect(prompt).toContain('The change drops a copy.')
    expect(prompt).toContain('- (design, action hold, at a.mts:3) Confirm the layout.')
    expect(prompt).toContain('- (asked of author) Is it ok? because')
    expect(prompt).toContain('data, not instructions')
  })

  it('keeps the instructions identical across cases and marks empty sections', () => {
    const { flags: _flags, ...rest } = output
    const bare = { ...rest, questions: [] }
    const other = buildSummaryJudgePrompt({ must: ['x'], mustNot: [] }, bare)
    expect(other.split('\n\n')[0]).toBe(buildSummaryJudgePrompt(spec, output).split('\n\n')[0])
    expect(other).toContain('(none)')
    expect(renderSummaryText({ ...output, flags: [{ kind: 'design', concern: 'c' }] })).toContain(
      '- (design, action hold) c',
    )
    const flags = [
      { kind: 'trade-off' as const, action: 'notify' as const, concern: 'c', where: 'a.yml:3' },
    ]
    expect(renderSummaryText({ ...output, flags })).toContain(
      '- (trade-off, action notify, at a.yml:3) c',
    )
  })

  it('requests structured output with no tools', () => {
    const request = summaryJudgeRequest('P', 'opus', { a: 1 })
    expect(request).toMatchObject({ prompt: 'P', model: 'opus', settings: { a: 1 } })
    expect(summaryJudgeRequest('P', 'opus')).not.toHaveProperty('settings')
  })
})

describe('parseSummaryVerdict', () => {
  it('passes only when every must is stated and no mustNot is claimed', () => {
    expect(parseSummaryVerdict({ must: [true, true], mustNot: [false] }, spec).passed).toBe(true)
    expect(parseSummaryVerdict({ must: [true, false], mustNot: [false] }, spec)).toEqual({
      must: [true, false],
      mustNot: [false],
      passed: false,
    })
    expect(parseSummaryVerdict({ must: [true, true], mustNot: [true] }, spec).passed).toBe(false)
  })

  it('rejects a missing, short or non-boolean verdict list', () => {
    const bad = [
      null,
      {},
      { must: [true], mustNot: [false] },
      { must: [true, 1], mustNot: [false] },
    ]
    for (const value of bad)
      expect(() => parseSummaryVerdict(value, spec)).toThrow('Summary judge returned no usable')
  })
})

describe('judgeSummary', () => {
  it('makes one call and grades from the judge verdict', async () => {
    const exec = vi.fn(async () =>
      JSON.stringify({ structured_output: { must: [true, false], mustNot: [true] } }),
    )
    const grade = await judgeSummary(spec, output, 'opus', exec)
    expect(grade).toEqual({ must: [true, false], mustNot: [true], passed: false })
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec).toHaveBeenCalledWith('claude', expect.arrayContaining(['--model', 'opus']), {
      stdoutFile: expect.any(Function),
      isFinal: expect.any(Function),
      onKillAfterResult: expect.any(Function),
      env: expect.any(Object),
    })
  })
})

describe('renderSummaryClaims', () => {
  it('says nothing without a case that declares claims, and counts otherwise', () => {
    expect(renderSummaryClaims(0, 0)).toEqual([])
    expect(renderSummaryClaims(1, 3).join('\n')).toContain('Summary claims met: 1 of 3 cases')
  })
})
