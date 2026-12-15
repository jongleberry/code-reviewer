import { describe, expect, it, vi } from 'vitest'

import { parseRepoConfig, type RepoConfigs } from '../review/rules/config.mts'
import { decline } from './rebase-decline.mts'
import { claimCommand } from './command-loop.mts'
import type { ReviewDeps } from './deps.mts'

const SHA = 'a'.repeat(40)
const TARGET = { repo: 'acme/widgets', pr: 4 }

const CONFIGS: RepoConfigs = {
  byOwner: new Map(),
  byRepo: new Map([
    ['acme/widgets', parseRepoConfig('{"checkRun":{"name":"Code review"}}', 'acme.json')],
  ]),
  problems: [],
}

function fakeDeps(options: {
  conflicting: boolean
  commented?: boolean
  commentFails?: boolean
  stacked?: boolean
  /** The pull request is in a native stack with this base. */
  stackBase?: string
}) {
  const labels = new Set(['final-review:requested'])
  const labelIo = {
    labels: vi.fn(async () => [...labels]),
    add: vi.fn(async (names: string[]) => {
      names.forEach((name) => labels.add(name))
    }),
    heldHead: vi.fn(async () => ({ head: undefined, placements: 0 })),
    labeledBy: vi.fn(async () => undefined),
    remove: vi.fn(async (name: string) => {
      labels.delete(name)
    }),
  }
  const pull = {
    state: 'open',
    mergeable: !options.conflicting,
    mergeableState: options.conflicting ? 'dirty' : 'clean',
    baseRef: options.stacked === true || options.stackBase !== undefined ? 'old' : 'main',
  }
  const run = vi.fn(async (args: readonly string[]) => {
    const path = args.find((arg) => arg.startsWith('repos/')) ?? ''
    if (options.commentFails === true && args.includes('POST') && path.endsWith('/comments')) {
      throw options.stacked === true ? '403 forbidden' : new Error('403 forbidden')
    }
    if (path === 'repos/acme/widgets/pulls/4') return JSON.stringify(pull)
    if (path === 'repos/acme/widgets') return 'main\n'
    if (path.startsWith('repos/acme/widgets/stacks?')) {
      return options.stackBase === undefined ? '' : '3\n'
    }
    if (path.startsWith('repos/acme/widgets/stacks/')) return `${options.stackBase}\n`
    if (path.includes('/issues/4/comments?')) return options.commented === true ? '9\n' : ''
    return 'https://example.test/check\n'
  })
  const deps = {
    authMode: () => 'app' as const,
    authIdentity: async () => ({ login: 'my-app[bot]' }),
    configs: () => CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    createLabelIo: () => labelIo,
    createIo: () => ({
      headSha: async () => SHA,
      descriptionHash: async () => 'd'.repeat(64),
      listReviews: async () => [],
      hasApprovalLabel: async () => false,
      trustedAuthors: async () => new Set(['bot']),
    }),
    runner: () => run,
  } as unknown as ReviewDeps
  return { deps, labels, run }
}

const writes = (run: { mock: { calls: unknown[][] } }) =>
  run.mock.calls.map(([args]) => args as string[]).filter((args) => args.includes('--method'))

it('comments on a dependency mismatch and releases the claim with an action required check', async () => {
  const { deps, labels, run } = fakeDeps({ conflicting: false })
  await claimCommand({}, () => TARGET, deps)
  const result = await decline(deps, TARGET, SHA, {
    reason: 'dependency',
    problem: 'Unknown Orbit #7',
  })
  expect(result.claimed).toBe(false)
  expect([...labels]).toEqual([])
  expect(writes(run).flat()).toContainEqual(expect.stringContaining('Unknown Orbit #7'))
  expect(writes(run).flat()).toContain('conclusion=action_required')
})

describe('claim of a pull request that needs a rebase', () => {
  it('comments, ends the request without a hold and completes the check as action_required', async () => {
    const { deps, labels, run } = fakeDeps({ conflicting: true })
    const outcome = await claimCommand({}, () => TARGET, deps)
    expect(outcome).toMatchObject({ claimed: false, reason: expect.stringContaining('rebase') })
    expect([...labels]).toEqual([])
    const [comment, check] = writes(run)
    expect(comment).toContain('repos/acme/widgets/issues/4/comments')
    expect(check).toContain('conclusion=action_required')
  })

  it('does not comment twice on the same head', async () => {
    const { deps, run } = fakeDeps({ conflicting: true, commented: true })
    await claimCommand({}, () => TARGET, deps)
    const commented = writes(run).some((args) =>
      args.some((arg) => arg.includes('/issues/4/comments')),
    )
    expect(commented).toBe(false)
  })

  it('still ends the request when the comment cannot be posted, and says so', async () => {
    const { deps, labels } = fakeDeps({ conflicting: true, commentFails: true })
    const outcome = await claimCommand({}, () => TARGET, deps)
    expect(outcome).toMatchObject({
      claimed: false,
      reason: expect.stringContaining('403 forbidden'),
    })
    expect([...labels]).toEqual([])
  })

  it('declines a pull request whose base is not the default branch and reports a non-Error failure', async () => {
    const { deps, labels } = fakeDeps({ conflicting: false, stacked: true, commentFails: true })
    const outcome = await claimCommand({}, () => TARGET, deps)
    expect(outcome).toMatchObject({
      claimed: false,
      reason: expect.stringContaining('targets old, not main, and is in no native stack'),
    })
    expect(outcome.reason).toContain('403 forbidden')
    expect([...labels]).toEqual([])
  })

  it('declines a native stack that is not based on the default branch', async () => {
    const { deps } = fakeDeps({ conflicting: false, stackBase: 'gone' })
    await expect(claimCommand({}, () => TARGET, deps)).resolves.toMatchObject({
      claimed: false,
      reason: 'rebase needed: the stack targets gone, not main',
    })
  })

  it('claims a pull request without conflicts', async () => {
    const { deps, labels } = fakeDeps({ conflicting: false })
    await expect(claimCommand({}, () => TARGET, deps)).resolves.toMatchObject({ claimed: true })
    expect(labels.has('final-review:in-progress')).toBe(true)
  })

  it('claims a conflicting pull request with --force', async () => {
    const { deps } = fakeDeps({ conflicting: true })
    await expect(claimCommand({ force: true }, () => TARGET, deps)).resolves.toMatchObject({
      claimed: true,
    })
  })
})
