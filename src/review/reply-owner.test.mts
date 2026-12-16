import { describe, expect, it, vi } from 'vitest'

import { createGhLabelIo } from './labels.mts'
import { claimReplies, releaseReplies } from './reply-claim.mts'
import { DEFAULT_LABELS } from './settings.mts'

const target = { repo: 'o/r', pr: 7 }
const marker = 'code-reviewer:replies:7'
const { processing } = DEFAULT_LABELS

describe('reply ownership on GitHub', () => {
  it('reserves the repository label before writing and deletes it by ID after release', async () => {
    const run = vi
      .fn<(args: string[]) => Promise<string>>()
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('LA_owner\n')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce(processing)
      .mockResolvedValue('')
    const claim = await claimReplies(createGhLabelIo(target, run), DEFAULT_LABELS, {})
    if (!claim.claimed) throw new Error(claim.reason)
    await releaseReplies(claim)
    expect(run).toHaveBeenNthCalledWith(3, [
      'api',
      '--method',
      'POST',
      'repos/o/r/labels',
      '-f',
      `name=${marker}`,
      '-f',
      'color=ededed',
      '-q',
      '.node_id',
    ])
    expect(run).toHaveBeenNthCalledWith(4, [
      'api',
      '--method',
      'POST',
      'repos/o/r/issues/7/labels',
      '-f',
      `labels[]=${processing}`,
    ])
    expect(run).toHaveBeenNthCalledWith(6, [
      'api',
      '--method',
      'DELETE',
      `repos/o/r/issues/7/labels/${encodeURIComponent(processing)}`,
      '--silent',
    ])
    expect(run).toHaveBeenNthCalledWith(7, [
      'api',
      'graphql',
      '-f',
      expect.stringContaining('deleteLabel'),
      '-f',
      'id=LA_owner',
    ])
  })

  it('confirms a duplicate marker and leaves the PR alone', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('HTTP 422')).mockResolvedValueOnce(marker)
    const io = createGhLabelIo(target, run)
    await expect(io.add([processing], 'replies')).resolves.toBeUndefined()
    expect(run).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenLastCalledWith([
      'api',
      'repos/o/r/labels/code-reviewer%3Areplies%3A7',
      '-q',
      '.name',
    ])
  })

  it('drops the reservation if adding in-progress fails', async () => {
    const failure = new Error('add failed')
    const run = vi
      .fn()
      .mockResolvedValueOnce('LA_temp')
      .mockRejectedValueOnce(failure)
      .mockResolvedValue('')
    await expect(createGhLabelIo(target, run).add([processing], 'replies')).rejects.toBe(failure)
    expect(run).toHaveBeenLastCalledWith([
      'api',
      'graphql',
      '-f',
      expect.stringContaining('deleteLabel'),
      '-f',
      'id=LA_temp',
    ])
  })
})
