import { describe, expect, it, vi } from 'vitest'

import { DiffUnavailableError } from '../diff-unavailable.mts'
import { HeadMovedError } from '../head-moved.mts'
import { failureSummary } from './failure-summary.mts'

const moved = new HeadMovedError('b'.repeat(40), 'a'.repeat(40))

describe('failureSummary when no diff could be read', () => {
  it('marks a pull request above the 300-file limit and drops the claim', async () => {
    const abort = vi.fn(async () => undefined)
    const summary = await failureSummary(new DiffUnavailableError('local', 'github', true), {
      abort,
    })
    expect(summary).toMatchObject({ claimed: true, diffTooLarge: true })
    expect(abort).toHaveBeenCalledOnce()
  })

  it('does not mark another failure to read the diff', async () => {
    const summary = await failureSummary(new DiffUnavailableError('local', 'github', false), {
      abort: vi.fn(async () => undefined),
    })
    expect(summary).not.toHaveProperty('diffTooLarge')
  })
})

describe('failureSummary when the head moved', () => {
  it('keeps the claim for a caller that reviews the new head under it', async () => {
    const abort = vi.fn(async () => undefined)
    const summary = await failureSummary(moved, { abort, keepClaimOnMove: true })
    expect(summary).toMatchObject({ claimed: true, headMoved: true })
    expect(abort).not.toHaveBeenCalled()
  })

  it('drops the claim for any other caller', async () => {
    const abort = vi.fn(async () => undefined)
    const summary = await failureSummary(moved, { abort })
    expect(summary).not.toHaveProperty('headMoved')
    expect(abort).toHaveBeenCalledOnce()
  })
})
