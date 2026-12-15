import { describe, expect, it, vi } from 'vitest'

vi.mock('./command-loop.mts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./command-loop.mts')>()),
  prepareCommand: vi.fn(async () => ({ headSha: 'sha' })),
}))
vi.mock('../review/post.mts', () => ({
  postFinalReview: vi.fn(async () => ({ verdict: 'Comment', reviews: [] })),
}))
vi.mock('../review/run/review.mts', () => ({
  runReview: vi.fn(async () => ({ ok: true, summary: { claimed: true } })),
}))

import { runReview, type ReviewSteps } from '../review/run/review.mts'
import { HeadMovedError } from '../review/head-moved.mts'
import { NO_CONFIGS } from '../review/rules/config.mts'
import { prepareCommand } from './command-loop.mts'
import { reviewCommand } from './command-review.mts'
import type { ReviewDeps } from './deps.mts'

const TARGET = { repo: 'acme/widgets', pr: 4 }

/** A pull request with no request label, over fakes that record every GitHub and tracker write. */
function fake() {
  const held = new Set<string>()
  const labelIo = {
    labels: vi.fn(async () => [...held]),
    add: vi.fn(async (names: string[]) => {
      names.forEach((name) => held.add(name))
    }),
    remove: vi.fn(async (name: string) => {
      held.delete(name)
    }),
    heldHead: vi.fn(async () => ({ head: undefined, placements: 0 })),
    labeledBy: vi.fn(async () => undefined),
  }
  const reviewIo = {
    headSha: vi.fn(async () => 'a'.repeat(40)),
    descriptionHash: vi.fn(async () => 'd'.repeat(64)),
    listReviews: vi.fn(async () => []),
    trustedAuthors: vi.fn(async () => new Set<string>()),
  }
  const run = vi.fn(async () => '')
  const append = vi.fn()
  const deps = {
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    learnings: () => undefined,
    authMode: () => 'gh' as const,
    authIdentity: async () => ({}),
    createLabelIo: () => labelIo,
    createIo: () => reviewIo,
    runner: () => run,
    guideReader: vi.fn(),
    pluginInfo: vi.fn(),
    exec: vi.fn(),
    references: () => '/refs',
    tracker: () => ({
      dir: '/state',
      read: () => undefined,
      append,
      now: () => new Date('2026-05-06T07:08:09.000Z'),
    }),
  } as unknown as ReviewDeps
  return { deps, labelIo, held, reviewIo, run, append }
}

async function wired(deps: ReviewDeps, flag: boolean) {
  await reviewCommand({ out: 'o', tree: 't', 'no-claim': flag }, TARGET, deps)
  return vi.mocked(runReview).mock.calls.at(-1)?.[0] as ReviewSteps
}

describe('reviewCommand --no-claim', () => {
  it('claims, skips and aborts without a label, check run or any GitHub call', async () => {
    const { deps, labelIo, reviewIo, run, append } = fake()
    const steps = await wired(deps, true)
    await expect(steps.claim()).resolves.toEqual({ claimed: true })
    await steps.skip('lockfile only', 'a'.repeat(40))
    await steps.abort('stopped')
    await expect(steps.declineDependency('Unknown Orbit #7', 'a'.repeat(40))).resolves.toEqual({
      claimed: false,
      reason: 'Unknown Orbit #7',
    })
    for (const call of [labelIo.add, labelIo.remove, labelIo.labels, reviewIo.headSha, run]) {
      expect(call).not.toHaveBeenCalled()
    }
    expect(append).not.toHaveBeenCalled()
  })

  it('leaves the claim for a follow-up when the prepared head has moved', async () => {
    const { deps, run, labelIo } = fake()
    const steps = await wired(deps, false)
    await expect(steps.declineDependency('Unknown Orbit #7', 'b'.repeat(40))).rejects.toThrow(
      HeadMovedError,
    )
    expect(run).not.toHaveBeenCalled()
    expect(labelIo.remove).not.toHaveBeenCalled()
  })

  it('posts the dependency correction for a claimed review', async () => {
    const { deps, run } = fake()
    const steps = await wired(deps, false)
    const outcome = await steps.declineDependency('Unknown Orbit #7', 'a'.repeat(40))
    expect(outcome.claimed).toBe(false)
    expect(run.mock.calls.flat(2)).toContainEqual(expect.stringContaining('Unknown Orbit #7'))
  })

  it('reviews a pull request with no request label', async () => {
    const { deps, labelIo } = fake()
    const steps = await wired(deps, true)
    // The labels fake is empty: without --no-claim, `claim` would refuse this pull request.
    expect((await steps.claim()).claimed).toBe(true)
    await steps.prepare()
    expect(prepareCommand).toHaveBeenCalledTimes(1)
    expect(labelIo.labels).not.toHaveBeenCalled()
  })

  it('writes no tracker row for a finished or a failed review', async () => {
    const { deps, append } = fake()
    await reviewCommand({ out: 'o', tree: 't', 'no-claim': true }, TARGET, deps)
    vi.mocked(runReview).mockRejectedValueOnce(new Error('boom'))
    await expect(
      reviewCommand({ out: 'o', tree: 't', 'no-claim': true }, TARGET, deps),
    ).rejects.toThrow('boom')
    expect(append).not.toHaveBeenCalled()
  })

  it('still claims and labels without the flag', async () => {
    const { deps, labelIo, held } = fake()
    const steps = await wired(deps, false)
    await expect(steps.claim()).resolves.toMatchObject({ claimed: false })
    held.add('final-review:requested')
    await expect(steps.claim()).resolves.toMatchObject({ claimed: true })
    expect(labelIo.add).toHaveBeenCalled()
  })
})
