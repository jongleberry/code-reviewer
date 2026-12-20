import { describe, expect, it, vi } from 'vitest'

import type { BranchNote } from '../learnings/promotion.mts'
import { isOwnNote, settleBranchNotes, type EndedPull } from './promote-learnings.mts'

const note = (
  over: { [K in keyof BranchNote['source']]?: BranchNote['source'][K] | undefined } = {},
  id = 'n1',
): BranchNote => ({
  id,
  version: 1,
  repository: 'acme/widgets',
  paths: ['/a.ts'],
  title: 't',
  description: 'd',
  markdown: 'm',
  source: {
    harness: 'claude',
    model: 'opus',
    sessionId: 's',
    pr: 7,
    evidence: 'https://github.com/Acme/Widgets/pull/7/commits/abc1234',
    ...over,
  } as BranchNote['source'],
})
const merged: EndedPull = {
  repo: 'acme/widgets',
  pr: 7,
  state: 'MERGED',
  branch: 'topic',
  mergeCommit: 'deadbeef',
  intoDefault: true,
}
const closed: EndedPull = { ...merged, state: 'CLOSED', mergeCommit: null }

const service = (notes: BranchNote[], truncated = false) => ({
  search: vi.fn(),
  get: vi.fn(),
  write: vi.fn(),
  branchNotes: vi.fn(async () => ({ notes, truncated })),
  promote: vi.fn(async () => undefined),
  archive: vi.fn(async () => undefined),
})

describe('isOwnNote', () => {
  it.each([
    ['this pull request commit URL, in any case', note(), true],
    ['another pull request', note({ pr: 8 }), false],
    ['no pull request', note({ pr: undefined }), false],
    [
      'evidence of another pull request',
      note({ evidence: 'https://github.com/acme/widgets/pull/8/commits/a' }),
      false,
    ],
    ['no evidence', note({ evidence: undefined }), false],
  ])('%s', (_, candidate, own) => {
    expect(isOwnNote(candidate, 'acme/widgets', 7)).toBe(own)
  })
})

describe('settleBranchNotes', () => {
  it('promotes only the reviewer own notes of a merged pull request', async () => {
    const svc = service([note(), note({ pr: 9 }, 'other')])
    const result = await settleBranchNotes([merged], { learnings: () => svc })
    expect(svc.branchNotes).toHaveBeenCalledWith('acme/widgets', 'topic')
    expect(svc.promote).toHaveBeenCalledTimes(1)
    expect(svc.promote).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'n1' }),
      'deadbeef',
      'Promoted after #7 merged as deadbeef',
    )
    expect(svc.archive).not.toHaveBeenCalled()
    expect(result).toEqual({ promoted: 1, archived: 0, failed: [], problems: [] })
  })

  it('leaves the notes of a pull request merged into another branch where they are', async () => {
    const svc = service([note()])
    const stacked = { ...merged, intoDefault: false }
    const result = await settleBranchNotes([stacked], { learnings: () => svc })
    expect(svc.branchNotes).not.toHaveBeenCalled()
    expect(svc.promote).not.toHaveBeenCalled()
    expect(result).toEqual({ promoted: 0, archived: 0, failed: [], problems: [] })
  })

  it('archives, and never promotes, the notes of a pull request closed unmerged', async () => {
    const svc = service([note()])
    const result = await settleBranchNotes([closed], { learnings: () => svc })
    expect(svc.promote).not.toHaveBeenCalled()
    expect(svc.archive).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'n1' }),
      '#7 closed unmerged: the change never reached the default branch',
      expect.objectContaining({ pr: 7, harness: 'code-reviewer' }),
    )
    expect(result).toMatchObject({ promoted: 0, archived: 1, failed: [] })
  })

  it('does nothing for a repository without a learnings service', async () => {
    expect(await settleBranchNotes([merged], { learnings: () => undefined })).toMatchObject({
      failed: [],
    })
    expect(await settleBranchNotes([merged], {})).toMatchObject({ failed: [] })
  })

  it('records a failure, keeps going, and leaves the pull request for the next sweep', async () => {
    const svc = service([note()])
    svc.promote.mockRejectedValueOnce(new Error('HTTP 409'))
    const second = { ...merged, pr: 8 }
    const result = await settleBranchNotes([merged, second], { learnings: () => svc })
    expect(result.failed).toEqual(['acme/widgets#7'])
    expect(result.problems).toEqual([
      'acme/widgets#7: branch notes not settled, retried next sweep: HTTP 409',
    ])
    expect(svc.branchNotes).toHaveBeenCalledTimes(2)
  })

  it('fails a merged pull request that has no merge commit, and a configuration error', async () => {
    const svc = service([note()])
    const noCommit = await settleBranchNotes([{ ...merged, mergeCommit: null }], {
      learnings: () => svc,
    })
    expect(noCommit.problems[0]).toContain('no merge commit')
    const broken = await settleBranchNotes([merged], {
      learnings: () => {
        throw new Error('AGENT_LEARNINGS_TOKEN is not set')
      },
    })
    expect(broken.failed).toEqual(['acme/widgets#7'])
  })

  it('settles what it read, then retries when more notes remain than one sweep reads', async () => {
    const svc = service([note()], true)
    const result = await settleBranchNotes([merged], { learnings: () => svc })
    expect(result.promoted).toBe(1)
    expect(result.failed).toEqual(['acme/widgets#7'])
  })
})
