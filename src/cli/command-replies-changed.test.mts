import { describe, expect, it, vi } from 'vitest'

import { changedSince } from './command-replies-changed.mts'

const range = { reviewed: 'a'.repeat(40), head: 'b'.repeat(40) }

describe('changedSince', () => {
  it('lists the files changed between two commits', async () => {
    const git = vi.fn(async () => 'M\0src/a.ts\0A\0src/b.ts\0')
    expect(await changedSince(git, '/tree', range.reviewed, range.head)).toEqual({
      files: ['src/a.ts', 'src/b.ts'],
      renamedFrom: new Map(),
    })
    expect(git).toHaveBeenCalledWith(expect.arrayContaining(['--name-status', '-M', '-z']))
  })

  it('lists a rename by its new path and keeps the old one', async () => {
    const git = vi.fn(async () => 'R087\0src/old.ts\0src/new.ts\0C100\0a.ts\0b.ts\0M\0c.ts\0')
    expect(await changedSince(git, '/tree', range.reviewed, range.head)).toEqual({
      files: ['src/new.ts', 'b.ts', 'c.ts'],
      renamedFrom: new Map([['src/new.ts', 'src/old.ts']]),
    })
  })

  it('stops at a cut-off record', async () => {
    const git = vi.fn(async () => 'M\0a.ts\0R100\0only-old.ts\0')
    expect((await changedSince(git, '/tree', range.reviewed, range.head)).files).toEqual(['a.ts'])
    const lone = vi.fn(async () => 'M\0a.ts\0M')
    expect((await changedSince(lone, '/tree', range.reviewed, range.head)).files).toEqual(['a.ts'])
  })

  it('lists nothing when git cannot say', async () => {
    const git = vi.fn(async () => {
      throw new Error('bad')
    })
    expect(await changedSince(git, '/tree', range.reviewed, range.head)).toEqual({
      files: [],
      renamedFrom: new Map(),
    })
  })
})
