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
  it('carries no count of files reviewed into review.json', () => {
    expect(buildReviewInput(parts)).not.toHaveProperty('unreviewed')
  })

  it('carries the files still unread after the completion pass, and nothing when none are', () => {
    expect(buildReviewInput({ ...parts, extras: { unread: ['src/a.ts'] } }).unread).toEqual([
      'src/a.ts',
    ])
    expect(buildReviewInput({ ...parts, extras: { unread: [] } })).not.toHaveProperty('unread')
    expect(buildReviewInput(parts)).not.toHaveProperty('unread')
  })
})
