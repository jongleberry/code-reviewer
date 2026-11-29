import { describe, expect, it } from 'vitest'

import { checkLoops } from './check-loops.mts'

describe('checkLoops', () => {
  it('reports a query in a map callback', () => {
    const loops = [{ method: 'map', callbackBody: 'query(id)', line: 3 }]
    expect(checkLoops(loops, 'report')).toEqual([{ line: 3, message: 'query inside a loop' }])
  })

  it('applies the policy to an unresolved callback', () => {
    const loops = [{ method: 'forEach', callbackBody: null, line: 7 }]
    expect(checkLoops(loops, 'report')).toHaveLength(1)
    expect(checkLoops(loops, 'ignore')).toEqual([])
  })
})
