import { describe, expect, it } from 'vitest'

import { squash } from './squash.mts'

describe('squash', () => {
  it('removes comments, collapses details, strips tags, and squeezes whitespace', () => {
    const body =
      '<!-- hidden -->Hello\n\n<b>bold</b>   text <details><summary>Sum</summary>long body</details> end'
    expect(squash(body)).toBe('Hello bold text [Sum] end')
  })

  it('truncates with an ellipsis', () => {
    expect(squash('abcdefghij', 5)).toBe('abcd…')
    expect(squash('abcde', 5)).toBe('abcde')
    expect(squash('x'.repeat(400))).toHaveLength(360)
  })
})
