import { describe, expect, it, vi } from 'vitest'

import { abortReview, claimReview, completeReview, createGhLabelIo } from './labels.mts'
import { fakeIo } from './labels-fake-io.mts'
import { DEFAULT_LABELS } from './settings.mts'

const {
  requested: REQUESTED_LABEL,
  processing: IN_PROGRESS_LABEL,
  held: HELD_LABEL,
} = DEFAULT_LABELS

describe('createGhLabelIo', () => {
  const target = { repo: 'o/r', pr: 7 }

  it('parses, trims, and drops blank label lines', async () => {
    const run = vi.fn(async (_args: readonly string[]) => ' a \n\nb b\n  \n')
    const io = createGhLabelIo(target, run)
    expect(await io.labels()).toEqual(['a', 'b b'])
    expect(run).toHaveBeenCalledWith([
      'api',
      '--paginate',
      'repos/o/r/issues/7/labels?per_page=100',
      '-q',
      '.[].name',
    ])
  })

  it('adds several labels with repeated -f flags', async () => {
    const run = vi.fn(async (_args: readonly string[]) => '')
    await createGhLabelIo(target, run).add(['x', 'y'])
    expect(run).toHaveBeenCalledWith([
      'api',
      '--method',
      'POST',
      'repos/o/r/issues/7/labels',
      '-f',
      'labels[]=x',
      '-f',
      'labels[]=y',
    ])
  })

  it('treats a 404 on removal as success, since the label is already gone', async () => {
    const run = vi.fn(async (_args: readonly string[]) => {
      throw new Error(
        'Command failed: gh api --method DELETE repos/o/r/issues/7/labels/final-review%3Aheld --silent\ngh: Label does not exist (HTTP 404)',
      )
    })
    await expect(createGhLabelIo(target, run).remove(HELD_LABEL)).resolves.toBeUndefined()
  })

  it('still throws any other removal failure', async () => {
    const failure = new Error('gh: Server Error (HTTP 500)')
    const run = vi.fn(async (_args: readonly string[]) => {
      throw failure
    })
    await expect(createGhLabelIo(target, run).remove(HELD_LABEL)).rejects.toBe(failure)
    const forbidden = new Error('gh: Forbidden (HTTP 403)')
    await expect(
      createGhLabelIo(target, async () => {
        throw forbidden
      }).remove(HELD_LABEL),
    ).rejects.toBe(forbidden)
  })

  it('url-encodes the removed label name', async () => {
    const run = vi.fn(async (_args: readonly string[]) => '')
    const io = createGhLabelIo(target, run)
    await io.remove('final-review:in-progress')
    await io.remove(HELD_LABEL)
    expect(run).toHaveBeenNthCalledWith(1, [
      'api',
      '--method',
      'DELETE',
      'repos/o/r/issues/7/labels/final-review%3Ain-progress',
      '--silent',
    ])
    expect(run).toHaveBeenNthCalledWith(2, [
      'api',
      '--method',
      'DELETE',
      'repos/o/r/issues/7/labels/final-review%3Aheld',
      '--silent',
    ])
  })

  it('rejects an invalid target', () => {
    expect(() => createGhLabelIo({ repo: 'bad', pr: 1 }, vi.fn())).toThrow('--repo')
  })
})

describe('claimReview', () => {
  it('swaps requested for in-progress, adding before removing', async () => {
    const io = fakeIo([REQUESTED_LABEL, 'other'])
    const outcome = await claimReview(io, DEFAULT_LABELS)
    expect(outcome).toEqual({
      claimed: true,
      added: [IN_PROGRESS_LABEL],
      removed: [REQUESTED_LABEL],
    })
    expect(io.calls).toEqual([`add:${IN_PROGRESS_LABEL}`, `remove:${REQUESTED_LABEL}`])
    expect([...io.set].sort()).toEqual([IN_PROGRESS_LABEL, 'other'].sort())
  })

  it('does not re-add in-progress or remove absent labels', async () => {
    const io = fakeIo([REQUESTED_LABEL, IN_PROGRESS_LABEL])
    const outcome = await claimReview(io, DEFAULT_LABELS)
    expect(outcome).toEqual({ claimed: true, added: [], removed: [REQUESTED_LABEL] })
    expect(io.calls).toEqual([`remove:${REQUESTED_LABEL}`])
  })

  it('refuses without the requested label', async () => {
    const io = fakeIo(['x'])
    expect(await claimReview(io, DEFAULT_LABELS)).toEqual({
      claimed: false,
      reason: 'no final-review:requested label',
      labels: ['x'],
    })
    expect(io.calls).toEqual([])
  })

  it('reports an in-progress review', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL])
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({
      claimed: false,
      reason: 'already in progress',
    })
  })

  it('claims anyway with force', async () => {
    const io = fakeIo([])
    expect(await claimReview(io, DEFAULT_LABELS, { force: true })).toEqual({
      claimed: true,
      added: [IN_PROGRESS_LABEL],
      removed: [],
    })
  })

  it('claims a held review with force and clears the hold', async () => {
    const io = fakeIo([HELD_LABEL])
    await claimReview(io, DEFAULT_LABELS, { force: true })
    expect([...io.set]).toEqual([IN_PROGRESS_LABEL])
  })

  it.each([{ stale: [REQUESTED_LABEL] }, { stale: [REQUESTED_LABEL, IN_PROGRESS_LABEL] }])(
    'keeps the claim when the first read after removal still shows $stale and the next confirms the swap',
    async ({ stale }) => {
      const io = fakeIo([REQUESTED_LABEL])
      const labels = io.labels.bind(io)
      let reads = 0
      io.labels = async () => (++reads === 3 ? stale : labels())
      expect(await claimReview(io, DEFAULT_LABELS)).toEqual({
        claimed: true,
        added: [IN_PROGRESS_LABEL],
        removed: [REQUESTED_LABEL],
      })
      expect([...io.set]).toEqual([IN_PROGRESS_LABEL])
    },
  )

  it('releases the label it added even when both reads still show the original request', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    const labels = io.labels.bind(io)
    io.labels = async () => [REQUESTED_LABEL]
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ reason: 'claim lost' })
    io.labels = labels
    expect([...io.set]).toEqual([REQUESTED_LABEL])
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: true })
  })

  it('releases only its own label when a request reappears after the swap', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 3) io.set.add(REQUESTED_LABEL)
      return original()
    }
    const outcome = await claimReview(io, DEFAULT_LABELS)
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect([...io.set]).toEqual([REQUESTED_LABEL])
  })

  it('backs off when another machine held it after the swap', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 3) io.set.add(HELD_LABEL)
      return original()
    }
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ reason: 'claim lost' })
  })

  it('keeps a hold another machine set between our read and our swap', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 2) io.set.add(HELD_LABEL)
      return original()
    }
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ reason: 'claim lost' })
    expect(io.set.has(HELD_LABEL)).toBe(true)
  })

  it('clears a hold on a forced claim', async () => {
    const io = fakeIo([HELD_LABEL])
    expect(await claimReview(io, DEFAULT_LABELS, { force: true })).toMatchObject({ claimed: true })
    expect(io.set.has(HELD_LABEL)).toBe(false)
  })

  it('undoes its claim and rethrows when a post-swap read fails', async () => {
    const failure = new Error('rate limited')
    for (const failing of ['labels', 'reviewedSince']) {
      const io = fakeIo([REQUESTED_LABEL])
      const original = io.labels.bind(io)
      let reads = 0
      io.labels = async () => {
        reads += 1
        if (failing === 'labels' && reads === 3) throw failure
        return original()
      }
      const reviewedSince = async () => {
        throw failure
      }
      await expect(claimReview(io, DEFAULT_LABELS, { reviewedSince })).rejects.toBe(failure)
      expect([...io.set]).toEqual([REQUESTED_LABEL])
    }
  })

  it('leaves an in-progress label it did not add when the undo runs', async () => {
    const failure = new Error('post-swap')
    const io = fakeIo([REQUESTED_LABEL, IN_PROGRESS_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 3) throw failure
      return original()
    }
    await expect(claimReview(io, DEFAULT_LABELS)).rejects.toBe(failure)
    expect([...io.set].sort()).toEqual([IN_PROGRESS_LABEL, REQUESTED_LABEL].sort())
  })

  it('still rethrows the original failure when the undo itself fails', async () => {
    const failure = new Error('post-swap')
    const io = fakeIo([REQUESTED_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 3) throw failure
      return original()
    }
    const add = io.add.bind(io)
    let adds = 0
    io.add = async (names) => {
      adds += 1
      if (adds > 1) throw new Error('undo failed')
      await add(names)
    }
    await expect(claimReview(io, DEFAULT_LABELS)).rejects.toBe(failure)
  })

  it('backs off when our in-progress label is gone after the swap', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 3) io.set.delete(IN_PROGRESS_LABEL)
      return original()
    }
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ reason: 'claim lost' })
  })

  it('backs off when a review of this head was posted since the claim began', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    const reviewedSince = vi.fn(async () => true)
    expect(await claimReview(io, DEFAULT_LABELS, { reviewedSince })).toMatchObject({
      claimed: false,
      reason: 'claim lost',
    })
    expect(reviewedSince).toHaveBeenCalledOnce()
    expect([...io.set]).toEqual([])
  })

  it('leaves a pre-existing claim alone when a review lands', async () => {
    const io = fakeIo([REQUESTED_LABEL, IN_PROGRESS_LABEL])
    const outcome = await claimReview(io, DEFAULT_LABELS, { reviewedSince: async () => true })
    expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
    expect([...io.set]).toEqual([IN_PROGRESS_LABEL])
  })

  it('keeps the claim when no review appeared, and skips the recheck with force', async () => {
    const reviewedSince = vi.fn(async () => false)
    expect(
      await claimReview(fakeIo([REQUESTED_LABEL]), DEFAULT_LABELS, { reviewedSince }),
    ).toMatchObject({ claimed: true })
    const forced = vi.fn(async () => true)
    expect(
      await claimReview(fakeIo([]), DEFAULT_LABELS, { force: true, reviewedSince: forced }),
    ).toMatchObject({ claimed: true })
    expect(forced).not.toHaveBeenCalled()
  })
})

describe('claimReview for a run that holds the claim', () => {
  const own = { force: true, ownClaim: true }

  it('answers the new request and removes nothing else', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL, REQUESTED_LABEL])
    expect(await claimReview(io, DEFAULT_LABELS, own)).toMatchObject({ claimed: true })
    expect([...io.set]).toEqual([IN_PROGRESS_LABEL])
    const bare = fakeIo([IN_PROGRESS_LABEL])
    expect(await claimReview(bare, DEFAULT_LABELS, own)).toMatchObject({ claimed: true })
    expect(bare.calls).toEqual([])
  })

  it('leaves a request alone when the claim is gone', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    expect(await claimReview(io, DEFAULT_LABELS, own)).toMatchObject({ reason: 'claim lost' })
    expect(io.calls).toEqual([])
  })

  it('releases its claim if a hold arrives during follow-up checkout, even forced', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: true })
    io.set.add(HELD_LABEL)
    io.set.add(REQUESTED_LABEL)
    expect(await claimReview(io, DEFAULT_LABELS, own)).toMatchObject({
      claimed: false,
      reason: 'claim lost',
      labels: [HELD_LABEL, REQUESTED_LABEL],
    })
    expect([...io.set]).toEqual([HELD_LABEL, REQUESTED_LABEL])
  })
})

describe('completeReview', () => {
  it('clears a hold when a person posts the held review', async () => {
    const io = fakeIo([HELD_LABEL])
    expect(await completeReview(io, DEFAULT_LABELS)).toEqual({ added: [], removed: [HELD_LABEL] })
  })

  it('removes in-progress and adds nothing: the check run records the outcome', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL, 'other'])
    expect(await completeReview(io, DEFAULT_LABELS)).toEqual({
      added: [],
      removed: [IN_PROGRESS_LABEL],
    })
    expect(io.calls).toEqual([`remove:${IN_PROGRESS_LABEL}`])
  })

  it('clears the request a held review put back', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    expect(await completeReview(io, DEFAULT_LABELS)).toEqual({
      added: [],
      removed: [REQUESTED_LABEL],
    })
    expect([...io.set]).toEqual([])
  })
})

describe('abortReview', () => {
  it('drops in-progress without requeue', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL])
    expect(await abortReview(io, DEFAULT_LABELS)).toEqual({
      added: [],
      removed: [IN_PROGRESS_LABEL],
    })
    expect(io.calls).toEqual([`remove:${IN_PROGRESS_LABEL}`])
  })

  it('requeues by removing in-progress, then adding requested', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL])
    expect(await abortReview(io, DEFAULT_LABELS, { requeue: true })).toEqual({
      added: [REQUESTED_LABEL],
      removed: [IN_PROGRESS_LABEL],
    })
    expect(io.calls).toEqual([`remove:${IN_PROGRESS_LABEL}`, `add:${REQUESTED_LABEL}`])
  })

  it('removes a request still on the pull request before adding it, so GitHub sends an event', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL, REQUESTED_LABEL])
    await abortReview(io, DEFAULT_LABELS, { requeue: true })
    expect(io.calls).toEqual([
      `remove:${IN_PROGRESS_LABEL}`,
      `remove:${REQUESTED_LABEL}`,
      `add:${REQUESTED_LABEL}`,
    ])
    expect([...io.set]).toEqual([REQUESTED_LABEL])
  })

  it('retries the request once when adding it back fails', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL])
    const add = vi.spyOn(io, 'add').mockRejectedValueOnce(new Error('502'))
    await abortReview(io, DEFAULT_LABELS, { requeue: true })
    expect(add).toHaveBeenCalledTimes(2)
    expect([...io.set]).toEqual([REQUESTED_LABEL])
  })

  it('says the pull request has no request label when the retry fails too', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL])
    vi.spyOn(io, 'add').mockRejectedValue(new Error('502'))
    await expect(abortReview(io, DEFAULT_LABELS, { requeue: true })).rejects.toThrow(
      /has no final-review:requested label and needs a person: 502/u,
    )
  })

  it('holds by adding held, never requested, before removing in-progress', async () => {
    const io = fakeIo([IN_PROGRESS_LABEL])
    expect(await abortReview(io, DEFAULT_LABELS, { hold: true })).toEqual({
      added: [HELD_LABEL],
      removed: [IN_PROGRESS_LABEL],
    })
    expect(io.calls).toEqual([`add:${HELD_LABEL}`, `remove:${IN_PROGRESS_LABEL}`])
  })

  it('clears a standing hold when aborting, with or without a requeue', async () => {
    const dropped = fakeIo([HELD_LABEL])
    await abortReview(dropped, DEFAULT_LABELS)
    expect([...dropped.set]).toEqual([])
    const requeued = fakeIo([IN_PROGRESS_LABEL, HELD_LABEL])
    await abortReview(requeued, DEFAULT_LABELS, { requeue: true })
    expect([...requeued.set]).toEqual([REQUESTED_LABEL])
  })
})

describe('claimReview when the head is already reviewed', () => {
  it('answers the request by removing it, and claims nothing', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    await expect(claimReview(io, DEFAULT_LABELS, { headReviewed: true })).resolves.toMatchObject({
      claimed: false,
      reason: 'head already reviewed',
    })
    expect([...io.set]).toEqual([])
  })

  it('changes nothing when no request is pending', async () => {
    const io = fakeIo(['other'])
    await claimReview(io, DEFAULT_LABELS, { headReviewed: true })
    expect(io.calls).toEqual([])
  })

  it('claims a head not yet finished, so a partial post is finished', async () => {
    const io = fakeIo([REQUESTED_LABEL])
    await expect(claimReview(io, DEFAULT_LABELS, { headReviewed: false })).resolves.toMatchObject({
      claimed: true,
    })
  })

  it('reviews again with force', async () => {
    const io = fakeIo([])
    await expect(
      claimReview(io, DEFAULT_LABELS, { force: true, headReviewed: true }),
    ).resolves.toMatchObject({
      claimed: true,
    })
    expect([...io.set]).toEqual([IN_PROGRESS_LABEL])
  })
})

describe('custom label names', () => {
  const names = {
    requested: 'review me',
    processing: 'reviewing',
    held: 'on hold',
  }

  it('claims, completes, and aborts with the configured names only', async () => {
    const io = fakeIo(['review me', REQUESTED_LABEL])
    await claimReview(io, names)
    expect([...io.set].sort()).toEqual([REQUESTED_LABEL, 'reviewing'].sort())
    await completeReview(io, names)
    expect([...io.set]).toEqual([REQUESTED_LABEL])
    const aborted = fakeIo(['reviewing'])
    await abortReview(aborted, names, { requeue: true })
    expect([...aborted.set]).toEqual(['review me'])
  })

  it('does not treat the default request label as a request', async () => {
    await expect(claimReview(fakeIo([REQUESTED_LABEL]), names)).resolves.toMatchObject({
      claimed: false,
      reason: 'no review me label',
    })
  })
})
