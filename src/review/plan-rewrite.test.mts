import { describe, expect, it } from 'vitest'

import type { FollowUpContext } from './context.mts'
import { planReview, type PlanInput } from './plan.mts'

const HEAD = 'a'.repeat(40)
const OLD = 'b'.repeat(40)

const reviewed: FollowUpContext = {
  title: 'T',
  author: 'octocat',
  intent: { body: '', issues: [] },
  headSha: HEAD,
  baseSha: 'c'.repeat(40),
  lines: 1000,
  reviewedSha: OLD,
  verdict: 'Comment',
  effort: null,
  commitsSince: null,
  unread: { threads: 0, ownReview: false },
  olderSkipped: false,
  unresolved: [],
  priorQuestions: [],
  others: [],
  othersDropped: 0,
  restatable: [],
  answerable: [],
}

/** A rewritten push: the own-change figures `prepare` measured stand in for the compare API's. */
function rewritten(since: Partial<NonNullable<PlanInput['since']>>) {
  return planReview({
    paths: ['src/a.ts'],
    reviewableLines: 1000,
    context: reviewed,
    since: { status: 'diverged', rewritten: true, paths: ['src/a.ts'], lines: 6, ...since },
  })
}

describe('planReview after history was rewritten', () => {
  it('reviews a small change to the pull request own diff as a follow-up from the reviewed head', () => {
    const result = rewritten({ sourceLines: 6 })
    expect(result).toMatchObject({
      mode: 'light',
      effort: 'low',
      sinceSha: OLD,
      sinceRewritten: true,
    })
    expect(result.reasons).toEqual([
      "History was rewritten and the pull request's own diff changed little: light review of that change.",
    ])
  })

  it('reviews in full when the own diff changed in more than half the pull request', () => {
    const result = rewritten({ lines: 600 })
    expect(result).toMatchObject({ mode: 'full', effort: 'high', sinceSha: null })
    expect(result).not.toHaveProperty('sinceRewritten')
    expect(result.reasons).toEqual([
      "The rewritten push changes more than half the pull request's own diff: high effort.",
    ])
  })

  it('reviews in full above followUpSourceLines, 100 by default', () => {
    expect(rewritten({ lines: 100, sourceLines: 100 }).mode).toBe('light')
    const result = rewritten({ lines: 101, sourceLines: 101 })
    expect(result.mode).toBe('full')
    expect(result.reasons).toEqual([
      'The rewritten push changes 101 lines of source (src/a.ts), more than 100: high effort.',
    ])
  })

  it('reviews in full when the changed lines are SQL in code', () => {
    const result = rewritten({ sqlInCode: ['src/a.ts'] })
    expect(result.reasons).toEqual(['The rewritten push changes SQL in src/a.ts: high effort.'])
  })

  it('reviews in full, and says why, when the change could not be computed', () => {
    const result = rewritten({ unavailable: 'The reviewed change does not apply', lines: 0 })
    expect(result).toMatchObject({ mode: 'full', sinceSha: null })
    expect(result.reasons).toEqual([
      "History was rewritten and the change to the pull request's own diff could not be computed (The reviewed change does not apply): high effort.",
    ])
  })

  it('reviews in full when the own diff renames files, which no reader can see alike', () => {
    const result = rewritten({ renames: ['src/b.ts'] })
    expect(result).toMatchObject({ mode: 'full', sinceSha: null })
    expect(result.reasons).toEqual(['The rewritten push renames files (src/b.ts): high effort.'])
  })

  it('still reviews in full when the own change was not measured', () => {
    const result = planReview({
      paths: ['src/a.ts'],
      reviewableLines: 1000,
      context: reviewed,
      since: { status: 'diverged', paths: [], lines: 0 },
    })
    expect(result.reasons).toEqual([
      'The reviewed SHA is not an ancestor of the head: high effort.',
    ])
  })
})
