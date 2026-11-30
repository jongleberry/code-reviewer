import { describe, expect, it } from 'vitest'

import { claimReview } from './labels.mts'
import { fakeIo } from './labels-fake-io.mts'
import { DEFAULT_LABELS } from './settings.mts'

const {
  requested: REQUESTED_LABEL,
  processing: IN_PROGRESS_LABEL,
  completed: COMPLETE_LABEL,
} = DEFAULT_LABELS

describe('claimReview when the claim swap fails', () => {
  it('releases the claim and rethrows when the swap fails after adding in-progress', async () => {
    const failure = new Error('remove failed')
    const io = fakeIo([REQUESTED_LABEL, COMPLETE_LABEL])
    const remove = io.remove.bind(io)
    io.remove = async (name) => {
      if (name === REQUESTED_LABEL) throw failure
      await remove(name)
    }
    await expect(claimReview(io, DEFAULT_LABELS)).rejects.toBe(failure)
    expect(io.set.has(IN_PROGRESS_LABEL)).toBe(false)
    expect(io.set.has(REQUESTED_LABEL)).toBe(true)
  })

  it('keeps an in-progress label it did not add when the swap fails', async () => {
    const failure = new Error('remove failed')
    const io = fakeIo([REQUESTED_LABEL, IN_PROGRESS_LABEL])
    const remove = io.remove.bind(io)
    io.remove = async (name) => {
      if (name === REQUESTED_LABEL) throw failure
      await remove(name)
    }
    await expect(claimReview(io, DEFAULT_LABELS)).rejects.toBe(failure)
    expect(io.set.has(IN_PROGRESS_LABEL)).toBe(true)
  })

  it('keeps an in-progress label another machine added before the swap read', async () => {
    const failure = new Error('gh: Server Error (HTTP 500)')
    const io = fakeIo([REQUESTED_LABEL])
    const original = io.labels.bind(io)
    let reads = 0
    io.labels = async () => {
      reads += 1
      if (reads === 2) io.set.add(IN_PROGRESS_LABEL)
      return original()
    }
    io.remove = async () => {
      throw failure
    }
    await expect(claimReview(io, DEFAULT_LABELS)).rejects.toBe(failure)
    expect(io.set.has(IN_PROGRESS_LABEL)).toBe(true)
  })

  it('writes nothing back when the swap fails before it changes anything', async () => {
    const failure = new Error('gh: Server Error (HTTP 500)')
    const readFails = fakeIo([REQUESTED_LABEL])
    const original = readFails.labels.bind(readFails)
    let reads = 0
    readFails.labels = async () => {
      reads += 1
      if (reads === 2) throw failure
      return original()
    }
    await expect(claimReview(readFails, DEFAULT_LABELS)).rejects.toBe(failure)
    expect(readFails.calls).toEqual([])
    const addFails = fakeIo([REQUESTED_LABEL])
    addFails.add = async () => {
      throw failure
    }
    await expect(claimReview(addFails, DEFAULT_LABELS)).rejects.toBe(failure)
    expect(addFails.calls).toEqual([])
  })

  it('does not queue a request on a forced claim that never had one', async () => {
    const failure = new Error('gh: Server Error (HTTP 500)')
    const io = fakeIo([COMPLETE_LABEL])
    const remove = io.remove.bind(io)
    io.remove = async (name) => {
      if (name === COMPLETE_LABEL) throw failure
      await remove(name)
    }
    await expect(claimReview(io, DEFAULT_LABELS, { force: true })).rejects.toBe(failure)
    expect(io.set.has(REQUESTED_LABEL)).toBe(false)
    expect(io.set.has(IN_PROGRESS_LABEL)).toBe(false)
  })

  it('still rethrows the swap failure when releasing the claim fails too', async () => {
    const failure = new Error('remove failed')
    const io = fakeIo([REQUESTED_LABEL])
    io.remove = async () => {
      throw failure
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
})
