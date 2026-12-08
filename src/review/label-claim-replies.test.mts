import { describe, expect, it } from 'vitest'

import { claimReplies, releaseReplies, undoClaim } from './label-claim-steps.mts'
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

  it('loses the claim when a request lands between the read and the swap, and leaves the labels', async () => {
    const io = fakeIo([])
    const labels = io.labels.bind(io)
    let reads = 0
    // Reads: the busy check, the swap's own, then the re-read; a request lands before the last.
    io.labels = async () => {
      reads += 1
      if (reads === 3) io.set.add(requested)
      return labels()
    }
    const outcome = await claimReplies(io, DEFAULT_LABELS, {})
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect(io.set.has(processing)).toBe(true)
    expect(io.set.has(requested)).toBe(true)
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
    const labels = io.labels.bind(io)
    let failing = false
    io.labels = async () => {
      if (failing) throw new Error('labels unavailable')
      return labels()
    }
    await expect(
      claimReplies(io, DEFAULT_LABELS, {
        reviewedSince: async () => {
          failing = true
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
