import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { RANGE_BYTES, SPLIT_BYTES, splitDiffRanges } from './diff-ranges.mts'
import { patchOf } from './large-diff-fake-io.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function outWith(patches: string[], name = 'diff'): string {
  const out = mkdtempSync(join(tmpdir(), 'diff-ranges-'))
  dirs.push(out)
  writeFileSync(join(out, `${name}.patch`), patches.join(''))
  return out
}

const patchesOf = (dir: string) => readdirSync(dir).filter((name) => name.endsWith('.patch'))
const bytesOf = (dir: string) =>
  patchesOf(dir).reduce((sum, name) => sum + readFileSync(join(dir, name)).length, 0)

describe('splitDiffRanges', () => {
  it('leaves a diff that one result holds as it is', () => {
    const out = outWith([patchOf('a.ts', SPLIT_BYTES - 1000)])
    expect(splitDiffRanges({ out, sinceSha: null })).toBeUndefined()
    expect(existsSync(join(out, 'ranges'))).toBe(false)
  })

  it('puts every changed file in exactly one range, each within the range size', () => {
    const out = outWith(Array.from({ length: 9 }, (_, at) => patchOf(`src/${at}.ts`, 60_000)))
    const ranges = splitDiffRanges({ out, sinceSha: null }) ?? []
    expect(ranges.length).toBeGreaterThan(1)
    expect(ranges.flatMap((range) => patchesOf(range.dir)).sort()).toEqual(
      Array.from({ length: 9 }, (_, at) => `000${at + 1}.patch`),
    )
    for (const range of ranges) {
      expect(bytesOf(range.dir)).toBeLessThanOrEqual(RANGE_BYTES)
      const index = readFileSync(join(range.dir, 'INDEX.md'), 'utf8')
      for (const name of patchesOf(range.dir)) expect(index).toContain(join(range.dir, name))
    }
    expect(ranges.map((range) => range.number)).toEqual(ranges.map((_, at) => at + 1))
    expect(ranges[0]).toMatchObject({
      count: ranges.length,
      changed: 9,
      label: `range 1 of ${ranges.length} (diff/0001.patch to 0002.patch)`,
    })
  })

  it('leaves out only a generated patch too large for one result, and names it', () => {
    const out = outWith([
      patchOf('a.ts', 1000),
      patchOf('test/__snapshots__/big.snap', SPLIT_BYTES + 1000),
      patchOf('test/__snapshots__/small.snap', 1000),
      patchOf('data/big.json', SPLIT_BYTES + 1000),
    ])
    const ranges = splitDiffRanges({ out, sinceSha: null }) ?? []
    expect(ranges.map((range) => patchesOf(range.dir))).toEqual([
      ['0001.patch', '0003.patch'],
      ['0004.patch'],
    ])
    expect(ranges[0]?.unread).toEqual(['test/__snapshots__/big.snap'])
  })

  it('counts configured generated paths as generated', () => {
    const out = outWith([patchOf('data/big.json', SPLIT_BYTES + 1000)])
    const ranges = splitDiffRanges({ out, sinceSha: null }, ['data/**']) ?? []
    expect(ranges).toEqual([expect.objectContaining({ files: 0, unread: ['data/big.json'] })])
  })

  it('splits the since-diff of a follow-up, not the whole diff', () => {
    const out = outWith([patchOf('a.ts', SPLIT_BYTES), patchOf('b.ts', 1000)], 'since')
    const ranges = splitDiffRanges({ out, sinceSha: 'a'.repeat(40) }) ?? []
    expect(ranges.map((range) => range.label)).toEqual([
      'range 1 of 2 (since/0001.patch)',
      'range 2 of 2 (since/0002.patch)',
    ])
    expect(splitDiffRanges({ out, sinceSha: null })).toBeUndefined()
  })
})
