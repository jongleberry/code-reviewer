import { describe, expect, it } from 'vitest'

import { assertReview } from './review-input.mts'

const SHA = 'a'.repeat(40)
const review = (extra: object = {}) => ({ sha: SHA, body: '', ...extra })
const finding = (extra: object) => review({ findings: [{ body: 'Text', ...extra }] })

describe('assertReview', () => {
  it('takes every field', () => {
    const place = { path: 'a', startLine: 1, line: 2, side: 'LEFT' }
    const full = {
      ...finding({ title: 't', severity: 's', ...place, data: {} }),
      baseSha: SHA,
      readThrough: 't',
      postId: 'p',
      verdict: 'v',
      data: {},
      event: 'APPROVE',
    }
    expect(() => assertReview(full)).not.toThrow()
    expect(() => assertReview(review({ event: undefined }))).not.toThrow()
  })

  it.each([
    [null, 'review must be an object'],
    [{ body: '' }, 'review.sha is required'],
    [{ sha: 'main', body: '' }, 'review.sha must be a full lowercase commit SHA'],
    [review({ baseSha: 'main' }), 'review.baseSha must be'],
    [review({ event: 'MERGE' }), 'review.event is not valid'],
    [review({ sevrity: 'x' }), 'unknown field `sevrity`'],
    [review({ toString: 'x' }), 'unknown field `toString`'],
    [review({ findings: {} }), 'review.findings is not valid'],
    [review({ findings: ['x'] }), 'review.findings[0] must be an object'],
    [finding({ body: ' ' }), 'review.findings[0].body is not valid'],
    [finding({ line: 0, path: 'a' }), 'review.findings[0].line is not valid'],
    [finding({ side: 'BOTH' }), 'review.findings[0].side is not valid'],
    [finding({ line: 3 }), 'line needs a path'],
    [finding({ path: 'a', startLine: 3 }), 'startLine must not be after'],
    [finding({ path: 'a', startLine: 3, line: 2 }), 'startLine must not be after'],
  ])('refuses %j', (value, message) => {
    expect(() => assertReview(value)).toThrow(message)
  })
})
