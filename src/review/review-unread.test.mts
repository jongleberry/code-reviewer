import { describe, expect, it } from 'vitest'

import { parseReviewInput } from './finding.mts'
import { unreadSection } from './header-lines.mts'

describe('unreadSection', () => {
  it('says nothing when every file was read', () => {
    expect(unreadSection(undefined)).toEqual([])
    expect(unreadSection([])).toEqual([])
  })

  it('names a few files in one line', () => {
    expect(unreadSection(['src/a.ts', 'src/b.ts'])).toEqual([
      'Could not read: `src/a.ts`, `src/b.ts`.',
    ])
  })

  it('collapses a long list under a one-line count', () => {
    const [section] = unreadSection(['a', 'b', 'c', 'd'])
    expect(section).toContain('Could not read 4 files.')
    expect(section).toContain('<details><summary>Files not read</summary>')
    expect(section).toContain('- `d`')
  })
})

describe('parseReviewInput unread', () => {
  it('keeps trimmed paths, bounded, and leaves the key out when there are none', () => {
    expect(parseReviewInput({ unread: [' src/a.ts '] }).unread).toEqual(['src/a.ts'])
    expect(parseReviewInput({ unread: [] })).not.toHaveProperty('unread')
    expect(parseReviewInput({}).unread).toBeUndefined()
    expect(
      parseReviewInput({ unread: Array.from({ length: 250 }, () => 'p') }).unread,
    ).toHaveLength(200)
  })

  it('rejects unread that is not a list of non-empty strings', () => {
    const failure = (raw: unknown) => {
      try {
        parseReviewInput(raw)
      } catch (error) {
        return (error as Error).message
      }
    }
    expect(failure({ unread: 'x' })).toBe('unread must be an array.')
    expect(failure({ unread: [' '] })).toBe('unread[0] must be a non-empty string.')
    expect(failure({ unread: [3] })).toBe('unread[0] must be a non-empty string.')
  })
})
