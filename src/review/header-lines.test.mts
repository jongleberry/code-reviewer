import { describe, expect, it } from 'vitest'

import { unreviewedFromBody, unreviewedSection } from './header-lines.mts'

describe('unreviewedFromBody', () => {
  it('reads back the count its line states', () => {
    const line = unreviewedSection({ count: 2, total: 5 }).join('\n')
    expect(unreviewedFromBody(`## [Comment] Code review\n\n${line}\n\nMore.`)).toEqual({
      unreviewed: { count: 2, total: 5 },
    })
  })

  it('reads nothing from a body without the line, or with counts that make no sense', () => {
    expect(unreviewedFromBody('## [Approve] Code review')).toEqual({})
    expect(unreviewedFromBody('5 of 2 files not reviewed.')).toEqual({})
  })
})
