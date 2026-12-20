import { describe, expect, it } from 'vitest'

import { classify, isRetryable } from './classify.mts'
import { runResult } from './dispatch-fake-io.mts'

const counts = (n: number) => ({ blocking: 0, high: 0, medium: n, low: 0 })
const limit = { harness: 'codex', resetText: null, resetsAt: null }

describe('classify', () => {
  it.each([
    ['a clean post', runResult(0), false, []],
    ['a noop', runResult(11, { reason: 'rebase needed' }), false, []],
    [
      'a post-merge approve',
      runResult(0, { postMerge: true, findings: counts(0), questions: 0 }),
      false,
      [],
    ],
    [
      'a held review',
      runResult(10, { reason: 'held for x' }),
      false,
      [{ kind: 'held', reason: 'held for x' }],
    ],
    [
      'a held review with only attention',
      runResult(10, { attention: ['a', 'b'] }),
      false,
      [{ kind: 'held', reason: 'a; b' }],
    ],
    [
      'a configuration problem',
      runResult(12, { reason: 'no plugin' }),
      false,
      [{ kind: 'configuration', reason: 'no plugin' }],
    ],
    ['a failure', runResult(13, { reason: 'boom' }), true, [{ kind: 'failed', reason: 'boom' }]],
    [
      'a parked usage limit',
      runResult(13, { reason: 'limit', usageLimit: limit }),
      false,
      [{ kind: 'usage-limit', reason: 'limit' }],
    ],
    [
      'a noop after a retry',
      runResult(11, { reason: 'unposted' }),
      true,
      [{ kind: 'failed', reason: 'unposted' }],
    ],
    [
      'a post with a notify flag',
      runResult(0, { attention: ['flag x (a.ts): bad'] }),
      false,
      [{ kind: 'flagged', reason: 'flag x (a.ts): bad' }],
    ],
    [
      'a post whose harness timed out',
      runResult(0, { problems: ['codex timed out'] }),
      false,
      [{ kind: 'problems', reason: 'codex timed out' }],
    ],
  ])('%s', (_name, line, retried, expected) => {
    expect(classify(line, retried)).toEqual(expected)
  })

  it('keeps every warning of a post-merge review that has findings', () => {
    const line = runResult(0, {
      postMerge: true,
      findings: counts(2),
      questions: 1,
      verdict: 'Comment',
      reviewUrl: 'https://example.test/r',
      attention: ['flag x'],
    })
    expect(classify(line, false)).toEqual([
      {
        kind: 'post-merge-findings',
        reason: '2 findings, 1 questions, verdict Comment: https://example.test/r',
      },
      { kind: 'flagged', reason: 'flag x' },
    ])
  })

  it('keeps the problems of a post-merge review that has findings', () => {
    const line = runResult(0, {
      postMerge: true,
      findings: counts(1),
      problems: ['codex timed out'],
    })
    expect(classify(line, false).map((item) => item.kind)).toEqual([
      'post-merge-findings',
      'problems',
    ])
  })

  it('keeps the problems of a failed or usage-limited run, such as a request label it could not restore', () => {
    const lost = 'could not restore the request label'
    expect(classify(runResult(13, { reason: 'boom', problems: [lost] }), true)).toEqual([
      { kind: 'failed', reason: `boom; ${lost}` },
    ])
    expect(
      classify(runResult(13, { reason: 'limit', problems: [lost], usageLimit: limit }), false),
    ).toEqual([{ kind: 'usage-limit', reason: `limit; ${lost}` }])
    expect(classify(runResult(13, { reason: `boom: ${lost}`, problems: [lost] }), true)).toEqual([
      { kind: 'failed', reason: `boom: ${lost}` },
    ])
    expect(classify(runResult(13, { problems: [lost] }), true)).toEqual([
      { kind: 'failed', reason: lost },
    ])
  })

  it('keeps the attention of a first-attempt noop', () => {
    expect(classify(runResult(11, { attention: ['could not release the claim'] }), false)).toEqual([
      { kind: 'flagged', reason: 'could not release the claim' },
    ])
  })

  it('keeps a post-merge review with neither findings nor questions routine', () => {
    expect(classify(runResult(0, { postMerge: true, findings: counts(0) }), false)).toEqual([])
  })

  it('counts no questions when the line has none', () => {
    expect(
      classify(runResult(0, { postMerge: true, findings: counts(1) }), false)[0]?.reason,
    ).toMatch(/^1 findings, 0 questions/u)
  })

  it('routes a post-merge review with only questions, and one that names no verdict or link', () => {
    expect(classify(runResult(0, { postMerge: true, questions: 2 }), false)).toEqual([
      {
        kind: 'post-merge-findings',
        reason: '0 findings, 2 questions, verdict none: no review url',
      },
    ])
  })
})

describe('isRetryable', () => {
  it('retries only a plain failure', () => {
    expect(isRetryable(runResult(13))).toBe(true)
    expect(isRetryable(runResult(13, { reason: 'the review may or may not have posted' }))).toBe(
      false,
    )
    expect(isRetryable(runResult(13, { usageLimit: limit }))).toBe(false)
    expect(isRetryable(runResult(10))).toBe(false)
  })
})
