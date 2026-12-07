import { describe, expect, it } from 'vitest'

import { parsePullRef } from './final-review-ref.mts'

describe('parsePullRef', () => {
  it('reads owner/repo#N and pull request URLs', () => {
    expect(parsePullRef('acme/widgets#4', undefined)).toEqual({ repo: 'acme/widgets', pr: 4 })
    expect(parsePullRef('https://github.com/acme/widgets/pull/12', undefined)).toEqual({
      repo: 'acme/widgets',
      pr: 12,
    })
    expect(parsePullRef('https://github.com/acme/widgets/pull/12/files?x=1', undefined)).toEqual({
      repo: 'acme/widgets',
      pr: 12,
    })
  })

  it('reads #N and N against --repo, and lets a full ref win over it', () => {
    expect(parsePullRef('#7', 'acme/widgets')).toEqual({ repo: 'acme/widgets', pr: 7 })
    expect(parsePullRef('7', 'acme/widgets')).toEqual({ repo: 'acme/widgets', pr: 7 })
    expect(parsePullRef('b/c#1', 'acme/widgets')).toEqual({ repo: 'b/c', pr: 1 })
  })

  it('rejects a bare number without --repo, other text, and number zero', () => {
    expect(() => parsePullRef('7', undefined)).toThrow('needs --repo')
    expect(() => parsePullRef('nonsense', 'acme/widgets')).toThrow('not owner/repo#N')
    expect(() => parsePullRef('acme/widgets#0', undefined)).toThrow('positive integer')
  })
})
