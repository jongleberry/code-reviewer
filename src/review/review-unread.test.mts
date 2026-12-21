import { describe, expect, it } from 'vitest'

import { parseReviewInput } from './finding.mts'
import { unreadSection } from './header-lines.mts'

describe('unreadSection', () => {
  it('says nothing when every file was read and nothing is cut off', () => {
    expect(unreadSection({})).toEqual([])
    expect(unreadSection({ unread: [], cutOff: [] })).toEqual([])
  })

  it('names a few files in one line', () => {
    expect(unreadSection({ unread: ['src/a.ts', 'src/b.ts'] })).toEqual([
      'Could not read: `src/a.ts`, `src/b.ts`.',
    ])
  })

  it('collapses a long list under a one-line count', () => {
    const [section] = unreadSection({ unread: ['a', 'b', 'c', 'd'] })
    expect(section).toContain('Could not read 4 files.')
    expect(section).toContain('<details><summary>Files not read</summary>')
    expect(section).toContain('- `d`')
  })

  it('keeps the total beside a bounded list', () => {
    const [section] = unreadSection({ unread: ['a', 'b', 'c', 'd'], unreadTotal: 250 })
    expect(section).toContain('Could not read 250 files (showing 4).')
  })

  it('names the cut-off steps when no file is named', () => {
    expect(unreadSection({ cutOff: ['rules', 'coverage'] })).toEqual([
      'Cut off and not re-read: rules, coverage.',
    ])
    expect(unreadSection({ unread: ['a'], cutOff: ['rules'] })).toEqual(['Could not read: `a`.'])
  })
})

describe('parseReviewInput unread', () => {
  it('keeps trimmed paths, bounded, and leaves the keys out when there are none', () => {
    expect(parseReviewInput({ unread: [' src/a.ts '] }).unread).toEqual(['src/a.ts'])
    expect(parseReviewInput({ unread: [] })).not.toHaveProperty('unread')
    expect(parseReviewInput({}).unread).toBeUndefined()
    expect(
      parseReviewInput({ unread: Array.from({ length: 250 }, () => 'p') }).unread,
    ).toHaveLength(200)
  })

  it('keeps the total only when it exceeds the list, and the cut-off steps', () => {
    expect(parseReviewInput({ unread: ['a'], unreadTotal: 300 }).unreadTotal).toBe(300)
    expect(parseReviewInput({ unread: ['a'], unreadTotal: 1 })).not.toHaveProperty('unreadTotal')
    expect(parseReviewInput({ cutOff: [' rules '] }).cutOff).toEqual(['rules'])
    expect(parseReviewInput({ cutOff: [] })).not.toHaveProperty('cutOff')
  })

  it('rejects unread, unreadTotal and cutOff of the wrong shape', () => {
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
    expect(failure({ cutOff: [''] })).toBe('cutOff[0] must be a non-empty string.')
    expect(failure({ unreadTotal: -1 })).toBe('unreadTotal must be a non-negative integer.')
    expect(failure({ unreadTotal: 'many' })).toBe('unreadTotal must be a non-negative integer.')
  })
})
