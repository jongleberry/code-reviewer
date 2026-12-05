import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../review/index.mts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../review/index.mts')>()),
  prepareReview: vi.fn(async () => ({ headSha: 'h' })),
}))

import { EARLIER_HEAD, memoryTracker, row } from '../review/earlier-fake-io.mts'
import { prepareReview } from '../review/index.mts'
import type { PrepareOptions } from '../review/prepare.mts'
import { runLoopCommand } from './command-loop.mts'
import { fakeDeps } from './command-loop-fake-io.mts'

afterEach(() => {
  vi.clearAllMocks()
})

/** The lookup `prepare` is handed, bound to a pull request whose tracker holds one unposted review. */
async function lookupFor(
  out: string,
  rows = [row({ repo: 'acme/widgets', pr: 4 })],
): Promise<NonNullable<PrepareOptions['earlier']>> {
  const { deps } = fakeDeps()
  const tracker = memoryTracker(rows)
  const target = () => ({ repo: 'acme/widgets', pr: 4 })
  await runLoopCommand('prepare', { out }, target, { ...deps, tracker: () => tracker })
  const options = vi.mocked(prepareReview).mock.lastCall?.[1] as PrepareOptions
  return options.earlier as NonNullable<PrepareOptions['earlier']>
}

describe('prepare and the base the posted review used', () => {
  it('looks the base up in the run directory of the posted head', async () => {
    const posted = 'c'.repeat(40)
    const base = 'd'.repeat(40)
    const { deps } = fakeDeps()
    const tracker = memoryTracker(
      [row({ repo: 'acme/widgets', pr: 4, head: posted, state: 'posted' })],
      { '/state/runs/o/r/7-bbbbbbbbbbbb': { 'context.json': JSON.stringify({ baseSha: base }) } },
    )
    const target = () => ({ repo: 'acme/widgets', pr: 4 })
    await runLoopCommand('prepare', { out: '/o' }, target, { ...deps, tracker: () => tracker })
    const options = vi.mocked(prepareReview).mock.lastCall?.[1] as PrepareOptions
    expect(options.reviewedBase?.(posted)).toBe(base)
    expect(options.reviewedBase?.('a'.repeat(40))).toBeUndefined()
  })
})

describe('prepare and an unposted review on this machine', () => {
  it('looks the pull request up in the tracker for the head prepare finds', async () => {
    const earlier = await lookupFor('/o')
    expect(earlier('a'.repeat(40))?.sha).toBe(EARLIER_HEAD)
    expect(earlier(EARLIER_HEAD)).toBeUndefined()
  })

  it('passes the posted head on, so only a review newer than the posted one is found', async () => {
    const posted = 'c'.repeat(40)
    const at = (startedAt: string) =>
      row({ repo: 'acme/widgets', pr: 4, head: posted, state: 'posted', startedAt })
    const unposted = row({ repo: 'acme/widgets', pr: 4 })
    const newer = await lookupFor('/o', [at('2026-11-22T09:00:00.000Z'), unposted])
    expect(newer('a'.repeat(40), posted)?.sha).toBe(EARLIER_HEAD)
    const older = await lookupFor('/o', [at('2026-11-22T11:00:00.000Z'), unposted])
    expect(older('a'.repeat(40), posted)).toBeUndefined()
  })

  it('does not take the run directory it is preparing into', async () => {
    const earlier = await lookupFor('/state/runs/o/r/7-bbbbbbbbbbbb')
    expect(earlier('a'.repeat(40))).toBeUndefined()
  })
})
