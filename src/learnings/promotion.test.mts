import { describe, expect, it, vi } from 'vitest'

import { createPromotion, MAX_BRANCH_NOTES, type BranchNote } from './promotion.mts'

const full = {
  id: 'n1',
  version: 3,
  repository: 'acme/widgets',
  paths: ['/a.ts', 5],
  title: 'Title',
  description: 'Description',
  markdown: 'Text',
  source: {
    harness: 'claude',
    model: 'opus',
    sessionId: 's',
    pr: 4,
    commit: 'abc1234',
    evidence: 'e',
  },
}

describe('branchNotes', () => {
  it('searches one branch without counting usage, then reads each note without counting', async () => {
    const call = vi.fn(async (method: string) =>
      method === 'POST' ? { results: [{ id: 'n1' }] } : full,
    )
    const { notes, truncated } = await createPromotion(call).branchNotes('acme/widgets', 'topic')
    expect(call.mock.calls).toEqual([
      [
        'POST',
        '/v1/search',
        {
          repository: 'acme/widgets',
          branches: ['topic'],
          limit: MAX_BRANCH_NOTES,
          countUsage: false,
        },
      ],
      ['GET', '/v1/learnings/n1?countUsage=false'],
    ])
    expect(notes).toEqual([{ ...full, paths: ['/a.ts'] }])
    expect(truncated).toBe(false)
  })

  it('reports a further page as truncated and keeps a source without a pull request or commit', async () => {
    const bare = { ...full, source: { harness: 'h', model: 'm', sessionId: 's' } }
    const call = vi.fn(async (method: string) =>
      method === 'POST' ? { results: [{ id: 'n1' }], nextCursor: 'c' } : bare,
    )
    const read = await createPromotion(call).branchNotes('acme/widgets', 'topic')
    expect(read.truncated).toBe(true)
    expect(read.notes[0]?.source).toEqual({ harness: 'h', model: 'm', sessionId: 's' })
  })

  it.each([
    ['no results', { nope: 1 }, 'without results'],
    ['a result without an id', { results: [{}] }, 'without an id'],
  ])('rejects a search with %s', async (_, answer, message) => {
    await expect(
      createPromotion(async () => answer).branchNotes('acme/widgets', 't'),
    ).rejects.toThrow(message)
  })

  it.each([
    ['not an object', 'x', 'without id, version or source'],
    ['without a source', { ...full, source: undefined }, 'without id, version or source'],
    ['without a harness', { ...full, source: { model: 'm', sessionId: 's' } }, 'missing field'],
    ['without a title', { ...full, title: undefined }, 'missing field'],
  ])('rejects a note %s', async (_, note, message) => {
    const call = async (method: string) => (method === 'POST' ? { results: [{ id: 'n1' }] } : note)
    await expect(createPromotion(call).branchNotes('acme/widgets', 't')).rejects.toThrow(message)
  })
})

describe('promote and archive', () => {
  const note = { ...full, paths: ['/a.ts'] } as BranchNote

  it('patches the whole note onto the default branch at its version, with the merge commit', async () => {
    const call = vi.fn(async () => ({}))
    await createPromotion(call).promote(note, 'deadbeef', 'Promoted')
    expect(call).toHaveBeenCalledWith('PATCH', '/v1/learnings/n1', {
      repository: 'acme/widgets',
      paths: ['/a.ts'],
      title: 'Title',
      description: 'Description',
      markdown: 'Text',
      source: { ...full.source, commit: 'deadbeef' },
      branch: null,
      version: 3,
      note: 'Promoted',
    })
  })

  it('archives at its version with the given source', async () => {
    const call = vi.fn(async () => ({}))
    const source = { harness: 'h', model: 'm', sessionId: 's' }
    await createPromotion(call).archive(note, 'Closed', source)
    expect(call).toHaveBeenCalledWith('POST', '/v1/learnings/n1/archive', {
      version: 3,
      note: 'Closed',
      source,
    })
  })
})
