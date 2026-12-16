import { describe, expect, it, vi } from 'vitest'

import { claimReplies, releaseReplies, undoClaim } from './label-claim-steps.mts'
import { createGhLabelIo } from './labels.mts'
import { fakeIo } from './labels-fake-io.mts'
import { DEFAULT_LABELS } from './settings.mts'

const { requested, processing, held } = DEFAULT_LABELS

describe('claimReplies', () => {
  it('takes in-progress and changes nothing else', async () => {
    const io = fakeIo([])
    const outcome = await claimReplies(io, DEFAULT_LABELS, {})
    expect(outcome).toMatchObject({ claimed: true, added: [processing], removed: [] })
    expect([...io.set]).toEqual([processing])
  })

  it.each([[requested], [processing], [held]])(
    'declines a pull request that carries %s, and changes nothing',
    async (label) => {
      const io = fakeIo([label])
      const outcome = await claimReplies(io, DEFAULT_LABELS, {})
      expect(outcome).toMatchObject({ claimed: false })
      expect(outcome.claimed === false && outcome.reason).toContain(label)
      expect(io.calls).toEqual([])
    },
  )

  it.each([requested, held, processing])(
    'sends no GitHub write when the final read sees %s',
    async (label) => {
      const run = vi.fn().mockResolvedValueOnce('').mockResolvedValue(label)
      const io = createGhLabelIo({ repo: 'o/r', pr: 7 }, run)
      expect(await claimReplies(io, DEFAULT_LABELS, {})).toMatchObject({
        claimed: false,
        labels: [label],
      })
      expect(run).toHaveBeenCalledTimes(2)
      for (const [args] of run.mock.calls) expect(args).toContain('--paginate')
    },
  )

  it('adds in-progress on GitHub after a clear final read', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValueOnce('')
      .mockResolvedValue(processing)
    const io = createGhLabelIo({ repo: 'o/r', pr: 7 }, run)
    expect(await claimReplies(io, DEFAULT_LABELS, {})).toMatchObject({ claimed: true })
    expect(run).toHaveBeenNthCalledWith(3, [
      'api',
      '--method',
      'POST',
      'repos/o/r/issues/7/labels',
      '-f',
      `labels[]=${processing}`,
    ])
  })

  it.each([true, false])(
    'keeps the winner when a paused add resumes, new request %s',
    async (request) => {
      const io = fakeIo([])
      const add = io.add.bind(io)
      io.add = async (...args) => {
        io.add = add
        const winner = await claimReplies(io, DEFAULT_LABELS, {})
        expect(winner.claimed).toBe(true)
        const result = await add(...args)
        if (request) io.set.add(requested)
        return result
      }
      const loser = await claimReplies(io, DEFAULT_LABELS, {})
      expect(loser).toMatchObject({ claimed: false, reason: 'claim lost' })
      expect(io.calls).toEqual([`add:${processing}`])
      expect([...io.set]).toEqual(request ? [processing, requested] : [processing])
      await releaseReplies(io, DEFAULT_LABELS)
      expect([...io.set]).toEqual(request ? [requested] : [])
    },
  )

  it.each([requested, held])('releases its own add when %s lands after it', async (label) => {
    const io = fakeIo([])
    const add = io.add.bind(io)
    io.add = async (...args) => {
      const result = await add(...args)
      io.set.add(label)
      return result
    }
    const recordRetry = vi.fn(() => vi.fn())
    const outcome = await claimReplies(io, DEFAULT_LABELS, { recordRetry })
    expect(recordRetry).not.toHaveBeenCalled()
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect([...io.set]).toEqual([label])
  })

  it('loses the claim when a review of this reviewer landed since the plan was read', async () => {
    const io = fakeIo([])
    const outcome = await claimReplies(io, DEFAULT_LABELS, { reviewedSince: async () => true })
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect([...io.set]).toEqual([])
  })

  it('gives the claim back and rethrows when the re-check fails', async () => {
    const io = fakeIo([])
    await expect(
      claimReplies(io, DEFAULT_LABELS, {
        reviewedSince: async () => {
          throw new Error('GitHub is down')
        },
      }),
    ).rejects.toThrow('GitHub is down')
    expect([...io.set]).toEqual([])
  })

  it('still rethrows the re-check failure when giving the claim back fails too', async () => {
    const io = fakeIo([])
    io.remove = async () => {
      throw new Error('release failed')
    }
    await expect(
      claimReplies(io, DEFAULT_LABELS, {
        reviewedSince: async () => {
          throw new Error('GitHub is down')
        },
      }),
    ).rejects.toThrow('GitHub is down')
  })
})

describe('releaseReplies', () => {
  it('drops in-progress', async () => {
    const io = fakeIo([processing])
    await releaseReplies(io, DEFAULT_LABELS)
    expect([...io.set]).toEqual([])
  })

  it.each([[requested], [held]])('keeps a %s placed meanwhile', async (label) => {
    const io = fakeIo([processing, label])
    await releaseReplies(io, DEFAULT_LABELS)
    expect([...io.set]).toEqual([label])
  })
})

describe('undoClaim', () => {
  it('puts back what the claim removed and drops the in-progress label it added', async () => {
    const io = fakeIo([processing])
    await undoClaim(io, DEFAULT_LABELS, { added: [processing], removed: [requested] })
    expect([...io.set]).toEqual([requested])
  })

  it('leaves in-progress alone when the claim did not add it, and adds nothing when nothing was removed', async () => {
    const io = fakeIo([processing])
    await undoClaim(io, DEFAULT_LABELS, { added: [], removed: [] })
    expect([...io.set]).toEqual([processing])
    expect(io.calls).toEqual([])
  })
})
