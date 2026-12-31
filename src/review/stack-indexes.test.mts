import { describe, expect, it } from 'vitest'

import { renderIndexFile, type DiffFile } from './diff-files.mts'
import { MAX_STACK_INDEX_BYTES, renderStackIndexes } from './stack-indexes.mts'

const file = (path: string): DiffFile => ({ path, text: '', added: 1, removed: 0 })
const member = (number: number, files: number) => ({
  dir: `/run/stack/${number}`,
  files: Array.from({ length: files }, (_, at) => file(`src/area-${number}/module-${at}.mts`)),
})
const bytes = (texts: readonly string[]) =>
  texts.reduce((total, text) => total + Buffer.byteLength(text), 0)
const full = ({ files, dir }: ReturnType<typeof member>) => renderIndexFile(files, dir)

describe('renderStackIndexes', () => {
  it('lists every file while the indexes fit together', () => {
    const members = [member(1, 10), member(2, 20)]
    expect(renderStackIndexes(members, new Set())).toStrictEqual(members.map(full))
  })

  it('bounds indexes that are each small and over the bound together, and states what is left out', () => {
    const members = [1, 2, 3, 4].map((number) => member(number, 500))
    const sizes = members.map((each) => Buffer.byteLength(full(each)))
    expect(Math.max(...sizes)).toBeLessThan(40_000)
    expect(sizes.reduce((a, b) => a + b)).toBeGreaterThan(MAX_STACK_INDEX_BYTES)
    const texts = renderStackIndexes(members, new Set(['src/area-1/module-499.mts']))
    expect(bytes(texts)).toBeLessThanOrEqual(MAX_STACK_INDEX_BYTES)
    expect(texts[0]).toContain('## Not listed, counted by directory')
    // The room left lists the member's other files too.
    expect(texts[0]).toContain('## In a directory this pull request changes (')
    // A file this pull request also changed is listed first, however late in the index it was.
    expect(texts[0]).toContain('## Also changed by this pull request (1)')
    expect(texts[0]).toContain('src/area-1/module-499.mts')
  })

  it('keeps a small index whole and gives the rest of the bound to the larger ones', () => {
    const members = [member(1, 3_000), member(2, 5), member(3, 3_000)]
    const texts = renderStackIndexes(members, new Set())
    expect(texts[1]).toBe(full(members[1]!))
    expect(texts[0]).toContain('## Not listed')
    expect(bytes(texts)).toBeLessThanOrEqual(MAX_STACK_INDEX_BYTES)
    expect(Buffer.byteLength(texts[0]!)).toBeGreaterThan(MAX_STACK_INDEX_BYTES / 4)
  })

  it('fills a share with other files when this pull request changes none of them', () => {
    const [text] = renderStackIndexes([member(1, 3_000)], new Set())
    expect(text).toContain('## Other files (')
    expect(text).toContain('## Not listed, counted by directory')
  })

  it('stays under the bound for a long stack whose shares are too small to list files', () => {
    const members = Array.from({ length: 80 }, (_, at) => member(at, 100))
    expect(bytes(renderStackIndexes(members, new Set()))).toBeLessThanOrEqual(MAX_STACK_INDEX_BYTES)
  })
})
