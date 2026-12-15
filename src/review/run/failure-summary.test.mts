import { StallError } from '../benchmark/exec.mts'
import { describe, expect, it, vi } from 'vitest'

import { DiffUnavailableError } from '../diff-unavailable.mts'
import { StepFailure } from '../../harness/runner.mts'
import { HeadMovedError } from '../head-moved.mts'
import { CostCeilingReached } from '../step-watch.mts'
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

describe('failureSummary when a step failed after it was billed', () => {
  const ran = { harness: 'claude', model: 'sonnet' } as never
  const billed = (costUsd: number | null) => ({ costUsd }) as never

  it('carries the cost the failed step was billed', async () => {
    const error = new StepFailure('bad answer', billed(0.7), ran, undefined)
    const summary = await failureSummary(error, { abort: vi.fn(async () => undefined) })
    expect(summary).toMatchObject({ claimed: true, error: 'bad answer', costUsd: 0.7 })
    expect(summary).not.toHaveProperty('costCeilingReached')
  })

  it('has no cost when the step reported none', async () => {
    const error = new StepFailure('bad answer', billed(null), ran, undefined)
    expect(await failureSummary(error, undefined)).not.toHaveProperty('costUsd')
    expect(
      await failureSummary(new StepFailure('x', null, ran, undefined), undefined),
    ).not.toHaveProperty('costUsd')
  })

  it('keeps the whole review spend when the ceiling stopped it', async () => {
    const summary = await failureSummary(new CostCeilingReached('verifier', 3.5, 3), undefined)
    expect(summary).toMatchObject({ costCeilingReached: true, costUsd: 3.5 })
  })
})

it('keeps stall details local and sends a safe cancellation reason to the check', async () => {
  const abort = vi.fn(async () => undefined)
  const detail = 'Verifier stalled\npending tool: Bash cat private.txt\n' + 'ghp_' + 'x'.repeat(36)
  const error = new StepFailure(
    detail,
    null,
    { harness: 'codex', model: 'm', waitedMs: 0, failure: 'timeout' },
    new StallError(detail, null, '', null),
  )
  const summary = await failureSummary(error, { abort })
  expect(summary.error).toContain('pending tool: Bash cat private.txt')
  expect(summary.error).not.toContain('ghp_')
  expect(abort).toHaveBeenCalledWith('A review step stalled without a verdict.')
})
