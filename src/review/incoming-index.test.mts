import { describe, expect, it } from 'vitest'

import { splitDiff } from './diff-files.mts'
import { MAX_INCOMING_INDEX_BYTES, patchPaths, renderIncomingIndex } from './incoming-index.mts'

const DIR = '/run/incoming'
const patch = (path: string, lines = 1) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,${lines} @@\n${'+x\n'.repeat(lines)}`
const render = (paths: readonly string[], changed: readonly string[]) =>
  renderIncomingIndex(splitDiff(paths.map((path) => patch(path)).join('')), DIR, new Set(changed))
const many = (count: number, name: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => name(index))
/** The files the index accounts for: one per row, plus the directory counts. */
function accounted(index: string) {
  const listed = index.match(/^- `.*\.patch` .*$/gmu) ?? []
  const counts = [...index.matchAll(/^- "(.*)": (\d+)$/gmu)].map(([, dir, count]) => ({
    dir,
    count: Number(count),
  }))
  return { listed, counts, total: listed.length + counts.reduce((sum, row) => sum + row.count, 0) }
}

describe('patchPaths', () => {
  it('holds both sides of a rename, with quoted paths decoded', () => {
    const renamed =
      'diff --git "a/caf\\303\\251.ts" b/new.ts\nrename from "caf\\303\\251.ts"\nrename to new.ts\n'
    const plain = 'diff --git a/x.ts b/y.ts\nrename from x.ts\nrename to y.ts\n'
    expect(patchPaths(`${patch('a.ts')}${renamed}${plain}`)).toEqual(
      new Set(['a.ts', 'new.ts', 'café.ts', 'y.ts', 'x.ts']),
    )
  })
})

describe('renderIncomingIndex', () => {
  it('lists every file of a small base change, the closest to the pull request first', () => {
    const diff = [patch('lib/far.ts', 9), patch('src/near.ts', 5), patch('src/a.ts')].join('')
    const index = renderIncomingIndex(splitDiff(diff), DIR, new Set(['src/a.ts']))
    expect(index.split('\n').slice(2)).toEqual([
      '# Changed files (3)',
      '',
      '## Also changed by this pull request (1)',
      '',
      `- \`${DIR}/0003.patch\` +1 -0 src/a.ts`,
      '',
      '## In a directory this pull request changes (1)',
      '',
      `- \`${DIR}/0002.patch\` +5 -0 src/near.ts`,
      '',
      '## Other files (1)',
      '',
      `- \`${DIR}/0001.patch\` +9 -0 lib/far.ts`,
      '',
    ])
  })

  it('counts the far files of a large base merge by directory and stays under the limit', () => {
    const far = many(4000, (at) => `packages/p${at % 40}/src/a-rather-long-file-name-${at}.ts`)
    const index = render([...far, 'src/near.ts', 'src/a.ts'], ['src/a.ts'])
    expect(Buffer.byteLength(index)).toBeLessThanOrEqual(MAX_INCOMING_INDEX_BYTES)
    const { listed, counts, total } = accounted(index)
    expect(listed.map((row) => row.split(' ').at(-1))).toEqual(['src/a.ts', 'src/near.ts'])
    expect(counts).toHaveLength(40)
    expect(counts).toContainEqual({ dir: 'packages/p7/src/', count: 100 })
    expect(total).toBe(4002)
  })

  it('rolls directories up into their parents when they do not fit one row each', () => {
    const far = many(4000, (at) => `packages/p${at % 4}/a-rather-long-directory-name-${at}/x.ts`)
    const { counts, total } = accounted(render([...far, 'root.ts'], []))
    expect(counts).toEqual([
      ...many(4, (at) => `packages/p${at}/`).map((dir) => ({ dir, count: 1000 })),
      { dir: '/', count: 1 },
    ])
    expect(total).toBe(4001)
  })

  it('stays under the limit when the top-level directories or the shared files do not fit', () => {
    const wide = many(4000, (at) => `a-rather-long-top-level-directory-${at}/x.ts`)
    expect(accounted(render(wide, [])).counts).toEqual([{ dir: '/', count: 4000 }])
    const shared = render(wide, wide)
    expect(Buffer.byteLength(shared)).toBeLessThanOrEqual(MAX_INCOMING_INDEX_BYTES)
    const { listed, total } = accounted(shared)
    expect(shared).toContain(`## Also changed by this pull request (${listed.length} of 4000)`)
    expect(listed.length).toBeGreaterThan(100)
    expect(total).toBe(4000)
  })
})
