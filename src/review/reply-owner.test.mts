import { describe, expect, it, vi } from 'vitest'

import { claimReview, createGhLabelIo } from './labels.mts'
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
      '-f',
      'description=Temporary code-reviewer reply claim',
      '-q',
      '.node_id',
    ])
    expect(run).toHaveBeenNthCalledWith(5, [
      'api',
      '--method',
      'POST',
      'repos/o/r/issues/7/labels',
      '-f',
      `labels[]=${processing}`,
    ])
    expect(run).toHaveBeenNthCalledWith(7, [
      'api',
      '--method',
      'DELETE',
      `repos/o/r/issues/7/labels/${encodeURIComponent(processing)}`,
      '--silent',
    ])
    expect(run).toHaveBeenNthCalledWith(8, [
      'api',
      'graphql',
      '-f',
      expect.stringContaining('deleteLabel'),
      '-f',
      'id=LA_owner',
    ])
  })

  it('confirms a duplicate marker and leaves the PR alone', async () => {
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('HTTP 422'))
      .mockResolvedValueOnce('LA_existing')
    const io = createGhLabelIo(target, run)
    await expect(io.add([processing], [processing])).resolves.toBeUndefined()
    expect(run).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenLastCalledWith([
      'api',
      'repos/o/r/labels/code-reviewer%3Areplies%3A7',
      '-q',
      'select(.description == "Temporary code-reviewer reply claim") | .node_id',
    ])
  })

  it.each(['HTTP 403', 'HTTP 422'])('surfaces %s without a competing owner', async (message) => {
    const failure = new Error(message)
    const run = vi.fn().mockRejectedValueOnce(failure).mockRejectedValueOnce(new Error('HTTP 404'))
    await expect(createGhLabelIo(target, run).add([processing], [processing])).rejects.toBe(failure)
  })

  it('does not treat an unreadable owner as a free PR', async () => {
    const failure = new Error('HTTP 503')
    const run = vi
      .fn()
      .mockResolvedValueOnce(DEFAULT_LABELS.requested)
      .mockRejectedValueOnce(failure)
    await expect(claimReview(createGhLabelIo(target, run), DEFAULT_LABELS)).rejects.toBe(failure)
  })

  it.each(['', 'null'])('rejects an invalid owner ID %j without deleting anything', async (id) => {
    const run = vi.fn().mockResolvedValue(id)
    await expect(createGhLabelIo(target, run).replyOwner?.()).rejects.toThrow(marker)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it.each(['confirmation', 'release'])(
    'keeps the %s failure if marker cleanup fails too',
    async (step) => {
      const failure = new Error(step)
      const io = createGhLabelIo(
        target,
        vi
          .fn()
          .mockResolvedValueOnce('')
          .mockResolvedValueOnce('')
          .mockResolvedValueOnce('LA_temp')
          .mockResolvedValueOnce('')
          .mockResolvedValueOnce('')
          .mockResolvedValueOnce(processing)
          .mockRejectedValue(new Error('cleanup failed')),
      )
      if (step === 'confirmation') {
        await expect(
          claimReplies(io, DEFAULT_LABELS, {
            reviewedSince: async () => {
              throw failure
            },
          }),
        ).rejects.toBe(failure)
      } else {
        const claim = await claimReplies(io, DEFAULT_LABELS, {})
        if (!claim.claimed) throw new Error(claim.reason)
        io.remove = async () => {
          throw failure
        }
        await expect(releaseReplies(claim)).rejects.toBe(failure)
      }
    },
  )

  it('does not reuse a full review claim taken before the reservation', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce('LA_temp')
      .mockResolvedValueOnce(processing)
      .mockResolvedValue('')
    await expect(
      createGhLabelIo(target, run).add([processing], [processing]),
    ).resolves.toBeUndefined()
    expect(run).toHaveBeenCalledTimes(3)
    expect(run).toHaveBeenLastCalledWith([
      'api',
      'graphql',
      '-f',
      expect.stringContaining('deleteLabel'),
      '-f',
      'id=LA_temp',
    ])
  })

  it('keeps the read failure when checking the reservation and releasing it both fail', async () => {
    const failure = new Error('read failed')
    const run = vi
      .fn()
      .mockResolvedValueOnce('LA_temp')
      .mockRejectedValueOnce(failure)
      .mockRejectedValue(new Error('cleanup failed'))
    await expect(createGhLabelIo(target, run).add([processing], [processing])).rejects.toBe(failure)
  })

  it('drops the reservation if adding in-progress fails', async () => {
    const failure = new Error('add failed')
    const run = vi
      .fn()
      .mockResolvedValueOnce('LA_temp')
      .mockResolvedValueOnce('')
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(new Error('cleanup failed'))
    await expect(createGhLabelIo(target, run).add([processing], [processing])).rejects.toBe(failure)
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
