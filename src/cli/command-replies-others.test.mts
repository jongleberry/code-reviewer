import { describe, expect, it, vi } from 'vitest'

import { changedSince, otherDiffs, SINCE_OTHER_CHARS } from './command-replies-others.mts'

const range = { reviewed: 'a'.repeat(40), head: 'b'.repeat(40) }
const finding = (text: string, reply = 'Fixed.') => ({
  path: 'src/a.test.ts',
  finding: text,
  replies: [{ text: reply }],
})

describe('changedSince', () => {
  it('lists the files changed between two commits', async () => {
    const git = vi.fn(async () => 'src/a.ts\0src/b.ts\0')
    expect(await changedSince(git, '/tree', range.reviewed, range.head)).toEqual([
      'src/a.ts',
      'src/b.ts',
    ])
    expect(git).toHaveBeenCalledWith(expect.arrayContaining(['--name-only', '-z']))
  })

  it('lists nothing when git cannot say', async () => {
    const git = vi.fn(async () => {
      throw new Error('bad')
    })
    expect(await changedSince(git, '/tree', range.reviewed, range.head)).toEqual([])
  })
})

describe('otherDiffs', () => {
  const git = vi.fn(async (args: string[]) => `diff of ${args.at(-1)}`)

  it('reads the changed files the finding or a reply names, except its own', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      finding('Fix the code in src/parse.ts.', 'Done in lib.ts too.'),
      ['src/a.test.ts', 'src/parse.ts', 'src/lib.ts', 'src/unrelated.ts'],
    )
    expect(found).toEqual([
      { path: 'src/parse.ts', diff: 'diff of src/parse.ts' },
      { path: 'src/lib.ts', diff: 'diff of src/lib.ts' },
    ])
  })

  it('skips an unchanged file and one whose diff git cannot read', async () => {
    const some = vi.fn(async (args: string[]) => {
      if (args.at(-1) === 'bad.ts') throw new Error('bad')
      return args.at(-1) === 'empty.ts' ? '  \n' : 'ok'
    })
    const found = await otherDiffs(
      some,
      '/tree',
      range,
      finding('See bad.ts, empty.ts and good.ts.'),
      ['bad.ts', 'empty.ts', 'good.ts'],
    )
    expect(found).toEqual([{ path: 'good.ts', diff: 'ok' }])
  })

  it('cuts the diffs to one total size', async () => {
    const big = vi.fn(async () => 'x'.repeat(SINCE_OTHER_CHARS - 10))
    const found = await otherDiffs(big, '/tree', range, finding('One.ts Two.ts Three.ts'), [
      'One.ts',
      'Two.ts',
      'Three.ts',
    ])
    expect(found.map((item) => item.path)).toEqual(['One.ts', 'Two.ts'])
    expect(found[1]?.diff.endsWith('\n[cut]')).toBe(true)
    expect(big).toHaveBeenCalledTimes(2)
  })
})
