import { describe, expect, it } from 'vitest'

import { buildReviewInput } from './review-input.mts'
import type { ReviewVerifierOutput } from './verify-output.mts'

const parts = {
  effort: 'medium' as const,
  skipped: [],
  findings: [],
  questions: [],
  dependencies: [],
  run: { out: '/run', sinceSha: null, hasRules: false },
  output: { summary: 'S' } as unknown as ReviewVerifierOutput,
}

describe('buildReviewInput', () => {
  it('carries the count of files nobody reviewed into review.json', () => {
    const unreviewed = { count: 2, total: 9 }
    expect(buildReviewInput({ ...parts, extras: { unreviewed } }).unreviewed).toEqual(unreviewed)
  })

  it('leaves it out when every file was reviewed or the count is unknown', () => {
    expect(buildReviewInput(parts)).not.toHaveProperty('unreviewed')
    expect(buildReviewInput({ ...parts, extras: { unreviewed: undefined } })).not.toHaveProperty(
      'unreviewed',
    )
  })
})
