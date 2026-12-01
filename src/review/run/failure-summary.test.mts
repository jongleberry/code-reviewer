import { describe, expect, it, vi } from 'vitest'

import { HeadMovedError } from '../head-moved.mts'
import { failureSummary } from './failure-summary.mts'

const moved = new HeadMovedError('b'.repeat(40), 'a'.repeat(40))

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
