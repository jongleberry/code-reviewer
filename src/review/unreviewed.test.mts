import { describe, expect, it } from 'vitest'

import { ReviewError, parseReviewInput } from './finding.mts'
import { unreviewedSection } from './header-lines.mts'
import { deriveVerdict, renderHeader } from './render.mts'
import { parseUnreviewed } from './unreviewed.mts'

const SHA = 'a'.repeat(40)
const blocking = {
  severity: 'blocking' as const,
  title: 'T',
  body: 'B',
  pillar: 'design' as const,
}
const review = (extra: object = {}) =>
  parseReviewInput({ effort: 'medium', summary: 'S', findings: [], questions: [], ...extra })

describe('unreviewed files and the verdict', () => {
  it('keeps an Approve when every file was reviewed', () => {
    expect(deriveVerdict([], [])).toBe('Approve')
    expect(deriveVerdict([], [], undefined)).toBe('Approve')
    expect(deriveVerdict([], [], { count: 0, total: 5 })).toBe('Approve')
    expect(renderHeader(review(), SHA)).toContain('## [Approve] Code review')
    expect(renderHeader(review(), SHA)).not.toContain('not reviewed')
  })

  it('lowers an Approve to a Comment and says how many files were not reviewed', () => {
    expect(deriveVerdict([], [], { count: 2, total: 5 })).toBe('Comment')
    const header = renderHeader(review({ unreviewed: { count: 2, total: 5 } }), SHA)
    expect(header).toContain('## [Comment] Code review')
    expect(header).toContain('2 of 5 files not reviewed.')
  })

  it('leaves Request Changes alone, and still says what was not reviewed', () => {
    expect(deriveVerdict([blocking], [], { count: 2, total: 5 })).toBe('Request Changes')
    const header = renderHeader(
      review({ findings: [blocking], unreviewed: { count: 1, total: 3 } }),
      SHA,
    )
    expect(header).toContain('## [Request Changes] Code review')
    expect(header).toContain('1 of 3 files not reviewed.')
  })

  it('accepts a given verdict that matches the unreviewed count and rejects one that does not', () => {
    const unreviewed = { count: 1, total: 3 }
    expect(review({ verdict: 'Comment', unreviewed }).unreviewed).toEqual(unreviewed)
    expect(() => review({ verdict: 'Approve', unreviewed })).toThrow(ReviewError)
  })
})

describe('unreviewedSection and parseUnreviewed', () => {
  it('says nothing when there is nothing to say', () => {
    expect(unreviewedSection(undefined)).toEqual([])
    expect(unreviewedSection({ count: 0, total: 4 })).toEqual([])
    expect(unreviewedSection({ count: 3, total: 4 })).toEqual(['3 of 4 files not reviewed.'])
  })

  it.each([
    [{ count: 2, total: 5 }, { unreviewed: { count: 2, total: 5 } }],
    [{ count: 0, total: 5 }, {}],
    [{ count: 6, total: 5 }, {}],
    [{ count: 1.5, total: 5 }, {}],
    [{ count: '1', total: 5 }, {}],
    [null, {}],
    [undefined, {}],
  ])('parses %j', (raw, expected) => {
    expect(parseUnreviewed(raw)).toEqual(expected)
  })
})
