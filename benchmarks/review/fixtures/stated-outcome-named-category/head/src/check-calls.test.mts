import { describe, expect, it } from 'vitest'

import { checkCalls } from './check-calls.mts'

describe('checkCalls', () => {
  const helpers = new Set(['fetch'])

  it('reports a call that reaches a sink', () => {
    const statements = [{ kind: 'call' as const, name: 'fetch', line: 2 }]
    expect(checkCalls(statements, helpers, 'report')).toHaveLength(1)
  })

  it('applies the policy to a call whose name was rebound by assignment', () => {
    const statements = [
      { kind: 'assign' as const, name: 'fetch', line: 1 },
      { kind: 'call' as const, name: 'fetch', line: 2 },
    ]
    expect(checkCalls(statements, helpers, 'report')).toHaveLength(1)
    expect(checkCalls(statements, helpers, 'ignore')).toEqual([])
  })
})
