import { expect, it } from 'vitest'

import { claimReview } from './labels.mts'
import { fakeIo } from './labels-fake-io.mts'
import { DEFAULT_LABELS } from './settings.mts'

const {
  requested: REQUESTED_LABEL,
  processing: IN_PROGRESS_LABEL,
  held: HELD_LABEL,
} = DEFAULT_LABELS

it('keeps the winning review’s claim when both swaps added it', async () => {
  const io = fakeIo([REQUESTED_LABEL])
  const add = io.add.bind(io)
  let live = false
  io.add = async (names) => {
    io.add = add
    expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: true })
    live = true
    await add(names)
  }
  const labels = io.labels.bind(io)
  io.labels = async () => (live ? [REQUESTED_LABEL] : labels())
  expect(await claimReview(io, DEFAULT_LABELS, { liveClaim: async () => live })).toMatchObject({
    reason: 'claim lost',
  })
  expect([...io.set]).toEqual([IN_PROGRESS_LABEL, REQUESTED_LABEL])
})

it('restores a lost request without releasing a pre-existing claim', async () => {
  const io = fakeIo([REQUESTED_LABEL, IN_PROGRESS_LABEL])
  io.labels = async () => [REQUESTED_LABEL, IN_PROGRESS_LABEL]
  expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ reason: 'claim lost' })
  expect([...io.set]).toEqual([IN_PROGRESS_LABEL, REQUESTED_LABEL])
})

it('restores a request when both reads show the stale hold removal in flight', async () => {
  const io = fakeIo([REQUESTED_LABEL, HELD_LABEL], 'old')
  const labels = io.labels.bind(io)
  let reads = 0
  io.labels = async () => (++reads > 2 && reads <= 4 ? [HELD_LABEL, IN_PROGRESS_LABEL] : labels())
  expect(await claimReview(io, DEFAULT_LABELS, { headSha: 'new' })).toMatchObject({
    reason: 'claim lost',
  })
  expect([...io.set]).toEqual([REQUESTED_LABEL])
  expect(await claimReview(io, DEFAULT_LABELS)).toMatchObject({ claimed: true })
})

it('keeps a winner’s claim while its marked review is still posting', async () => {
  const io = fakeIo([REQUESTED_LABEL])
  const outcome = await claimReview(io, DEFAULT_LABELS, {
    reviewedSince: async () => true,
    liveClaim: async () => true,
  })
  expect(outcome).toMatchObject({ reason: 'claim lost' })
  expect([...io.set]).toEqual([IN_PROGRESS_LABEL])
})

it('does not recreate a released claim while the winner completes its check', async () => {
  const io = fakeIo([REQUESTED_LABEL, IN_PROGRESS_LABEL])
  const labels = io.labels.bind(io)
  io.labels = async () => {
    const initial = await labels()
    io.labels = labels
    io.set.clear()
    return initial
  }
  const outcome = await claimReview(io, DEFAULT_LABELS, {
    reviewedSince: async () => true,
    liveClaim: async () => true,
  })
  expect(outcome).toMatchObject({ claimed: false, reason: 'claim lost' })
  expect([...io.set]).toEqual([])
  expect(io.calls).toEqual([])
})
