import { describe, expect, it, vi } from 'vitest'

import { undoClaim } from './label-claim-steps.mts'
import { claimReplies, releaseReplies } from './reply-claim.mts'
import { abortReview, claimReview } from './labels.mts'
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

  it.each([
    { request: false, reviewed: false },
    { request: false, reviewed: true },
    { request: true, reviewed: false },
  ])('elects one owner when both add with %o', async ({ request, reviewed }) => {
    const io = fakeIo([])
    const add = io.add.bind(io)
    let winner: Awaited<ReturnType<typeof claimReplies>> | undefined
    io.add = async (names, mode) => {
      // Finish the competing claim while the first add is suspended.
      io.add = add
      winner = await claimReplies(io, DEFAULT_LABELS, {})
      const result = await add(names, mode)
      if (request) io.set.add(requested)
      return result
    }

    const loser = await claimReplies(io, DEFAULT_LABELS, { reviewedSince: async () => reviewed })
    expect(io.calls).toEqual([`add:${processing}`, `add:${processing}`])
    expect(loser).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect(winner).toMatchObject({ claimed: true, added: [processing] })
    expect(io.set).toEqual(new Set(request ? [processing, requested] : [processing]))
    if (!winner?.claimed) throw new Error('missing winner')
    await releaseReplies(winner)
    expect(io.set).toEqual(new Set(request ? [requested] : []))
  })

  it.each([processing, requested, held])(
    'backs off when %s appears before the swap',
    async (label) => {
      const io = fakeIo([])
      const labels = io.labels.bind(io)
      io.labels = async () => {
        const before = await labels()
        io.set.add(label)
        return before
      }
      const outcome = await claimReplies(io, DEFAULT_LABELS, {})
      expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
      expect(io.calls).toEqual([])
    },
  )

  it.each([requested, held])('releases a lone claim interrupted by %s', async (label) => {
    const io = fakeIo([])
    const labels = io.labels.bind(io)
    let reads = 0
    // Reads: the busy check, the swap's own, then the re-read; a request lands before the last.
    io.labels = async () => {
      reads += 1
      if (reads === 3) io.set.add(label)
      return labels()
    }
    const recordRetry = vi.fn(() => vi.fn())
    const outcome = await claimReplies(io, DEFAULT_LABELS, { recordRetry })
    expect(recordRetry).not.toHaveBeenCalled()
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect([...io.set]).toEqual([label])
    io.set.delete(label)
    expect(await claimReplies(io, DEFAULT_LABELS, {})).toMatchObject({ claimed: true })
  })

  it('protects the request from a full review during reply rollback', async () => {
    const io = fakeIo([])
    const remove = io.remove.bind(io)
    const add = io.add.bind(io)
    io.add = async (names, mode) => {
      const release = await add(names, mode)
      io.set.add(requested)
      return release
    }
    io.remove = async (name) => {
      expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: false })
      expect(io.set).toEqual(new Set([processing, requested]))
      await remove(name)
    }
    expect(await claimReplies(io, DEFAULT_LABELS, {})).toMatchObject({ claimed: false })
    expect([...io.set]).toEqual([requested])
    io.remove = remove
    io.add = add
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: true })
  })

  it('loses the claim when a review of this reviewer landed since the plan was read', async () => {
    const io = fakeIo([])
    const outcome = await claimReplies(io, DEFAULT_LABELS, { reviewedSince: async () => true })
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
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

describe('recovering interrupted replies', () => {
  it('keeps an existing request if the interrupted marker cannot be removed', async () => {
    const io = fakeIo([requested, processing])
    const failure = new Error('marker unavailable')
    io.replyOwner = async () => async () => {
      throw failure
    }
    await expect(
      abortReview(io, DEFAULT_LABELS, { requeue: true, recoverReplies: true }),
    ).rejects.toBe(failure)
    expect([...io.set]).toEqual([requested])
  })

  it.each([true, false])(
    'clears ownership before a new request with requeue %s',
    async (requeue) => {
      const io = fakeIo([])
      expect(await claimReplies(io, DEFAULT_LABELS, {})).toMatchObject({ claimed: true })
      const add = io.add.bind(io)
      io.add = async (names, blockers) => {
        const result = await add(names, blockers)
        if (names.includes(requested)) {
          expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: true })
        }
        return result
      }
      await abortReview(io, DEFAULT_LABELS, { requeue, recoverReplies: true })
      expect(await io.replyOwner?.()).toBeUndefined()
      expect([...io.set]).toEqual(requeue ? [processing] : [])
    },
  )
})

describe('releaseReplies', () => {
  it('cannot release a subsequent owner twice with the old claim', async () => {
    const io = fakeIo([])
    const first = await claimReplies(io, DEFAULT_LABELS, {})
    if (!first.claimed) throw new Error(first.reason)
    await releaseReplies(first)
    const second = await claimReplies(io, DEFAULT_LABELS, {})
    expect(second.claimed).toBe(true)
    await releaseReplies(first)
    expect([...io.set]).toEqual([processing])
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
