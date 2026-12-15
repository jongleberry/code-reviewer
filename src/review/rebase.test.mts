import { describe, expect, it, vi } from 'vitest'

import {
  commentDecline,
  findRebaseBlock,
  rebaseComment,
  rebaseMarker,
  rebaseStep,
} from './rebase.mts'

const SHA = 'a'.repeat(40)

type World = {
  pull: Record<string, unknown>
  /** The numbers of the native stacks the pull request is in; none when empty. */
  stacks?: number[]
  /** The base branch of each of those stacks. */
  stackBase?: string
  /** The stacks API answers with this error, as a 404 where the feature is unavailable. */
  stacksError?: string
  comments?: string
}

function runner(world: World) {
  return vi.fn(async (args: readonly string[]) => {
    const path = args.find((arg) => arg.startsWith('repos/')) ?? ''
    if (path.startsWith('repos/o/r/stacks') && world.stacksError !== undefined) {
      throw new Error(world.stacksError)
    }
    if (path === 'repos/o/r/pulls/5') return JSON.stringify(world.pull)
    if (path === 'repos/o/r') return 'main\n'
    if (path.startsWith('repos/o/r/stacks?')) return (world.stacks ?? []).join('\n')
    if (path.startsWith('repos/o/r/stacks/')) return `${world.stackBase ?? ''}\n`
    if (path.startsWith('repos/o/r/issues/5/comments?')) return world.comments ?? ''
    return ''
  })
}

const pull = (read: Record<string, unknown>) => ({
  state: 'open',
  mergeable: true,
  mergeableState: 'clean',
  ...read,
})

describe('findRebaseBlock', () => {
  it('blocks a pull request GitHub reports as conflicting', async () => {
    const run = runner({
      pull: pull({ mergeable: false, mergeableState: 'dirty', baseRef: 'main' }),
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toEqual({
      reason: 'conflict',
      defaultBranch: 'main',
      branch: 'main',
    })
  })

  it('reviews when mergeable is not computed yet or the pull request is only behind', async () => {
    for (const read of [
      { mergeable: null, mergeableState: 'unknown' },
      { mergeable: true, mergeableState: 'behind' },
      { mergeable: false, mergeableState: 'blocked' },
    ]) {
      const run = runner({ pull: pull({ baseRef: 'main', ...read }) })
      await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
    }
  })

  it('declines a pull request on another base that is in no native stack', async () => {
    const run = runner({ pull: pull({ baseRef: 'old' }) })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toEqual({
      reason: 'native-stack',
      defaultBranch: 'main',
      branch: 'old',
    })
  })

  it('declines a native stack whose base is not the default branch', async () => {
    const run = runner({ pull: pull({ baseRef: 'a' }), stacks: [3], stackBase: 'gone' })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toEqual({
      reason: 'stack',
      defaultBranch: 'main',
      branch: 'gone',
    })
  })

  it('reviews a pull request in a native stack based on the default branch', async () => {
    const run = runner({ pull: pull({ baseRef: 'a' }), stacks: [3], stackBase: 'main' })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('checks a pull request in a native stack for conflicts with its own base', async () => {
    const run = runner({
      pull: pull({ mergeable: false, mergeableState: 'dirty', baseRef: 'a' }),
      stacks: [3],
      stackBase: 'main',
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toMatchObject({
      reason: 'conflict',
      branch: 'a',
    })
  })

  it('does not read the stacks of a pull request on the default branch', async () => {
    const run = runner({ pull: pull({ baseRef: 'main' }), stacksError: '500' })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('lets the review go ahead when the stacks API fails or names no base, and still checks conflicts', async () => {
    const failing = runner({ pull: pull({ baseRef: 'a' }), stacksError: '404 Not Found' })
    await expect(findRebaseBlock(failing, 'o/r', 5)).resolves.toBeUndefined()
    const nameless = runner({ pull: pull({ baseRef: 'a' }), stacks: [3] })
    await expect(findRebaseBlock(nameless, 'o/r', 5)).resolves.toBeUndefined()
    const conflicting = runner({
      pull: pull({ mergeable: false, mergeableState: 'dirty', baseRef: 'a' }),
      stacksError: '404 Not Found',
    })
    await expect(findRebaseBlock(conflicting, 'o/r', 5)).resolves.toMatchObject({
      reason: 'conflict',
    })
  })

  it('leaves a merged or closed pull request alone', async () => {
    const run = runner({ pull: pull({ state: 'closed', baseRef: 'old' }) })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('reviews when GitHub cannot be read', async () => {
    const run = vi.fn(async () => {
      throw new Error('502')
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })
})

describe('commentDecline', () => {
  const block = { reason: 'conflict', defaultBranch: 'main', branch: 'main' } as const

  it('posts one comment that carries the marker for the head and reason', async () => {
    const run = runner({ pull: {} })
    await expect(commentDecline(run, 'o/r', 5, SHA, block, 'bot')).resolves.toBe(true)
    const post = run.mock.calls.map(([args]) => args).find((args) => args.includes('POST'))
    expect(post).toContain('repos/o/r/issues/5/comments')
    expect(post?.find((arg) => arg.startsWith('body='))).toContain(rebaseMarker(SHA, 'conflict'))
  })

  it('does not post the same head and reason twice', async () => {
    const run = runner({ pull: {}, comments: '123\n' })
    await expect(commentDecline(run, 'o/r', 5, SHA, block, 'bot')).resolves.toBe(false)
    expect(run.mock.calls.some(([args]) => args.includes('POST'))).toBe(false)
  })
})

describe('the stack comment and check', () => {
  const block = { reason: 'stack', defaultBranch: 'main', branch: 'old' } as const

  it('tells the author to retarget the stack and marks the head and reason', async () => {
    const run = runner({ pull: {} })
    await expect(commentDecline(run, 'o/r', 5, SHA, block, undefined)).resolves.toBe(true)
    const post = run.mock.calls.map(([args]) => args).find((args) => args.includes('POST'))
    const body = post?.find((arg) => arg.startsWith('body=')) ?? ''
    expect(body).toContain('based on `old`, not `main`')
    expect(body).toContain(rebaseMarker(SHA, 'stack'))
  })

  it('completes the check as action_required for either reason', () => {
    const url = 'https://example.test/pull/5'
    expect(rebaseStep(block, url)).toMatchObject({
      conclusion: 'action_required',
      title: 'Rebase needed',
      summary: expect.stringContaining('old'),
      url,
    })
    expect(
      rebaseStep({ reason: 'conflict', defaultBranch: 'main', branch: 'main' }, url).summary,
    ).toContain('conflicts')
  })

  it('names the native stack and the check title for a pull request outside one', () => {
    const none = { reason: 'native-stack', defaultBranch: 'main', branch: 'old' } as const
    expect(rebaseComment(none, SHA)).toContain('gh stack')
    expect(rebaseComment(none, SHA)).toContain(rebaseMarker(SHA, 'native-stack'))
    expect(rebaseStep(none, 'https://example.test/pull/5')).toMatchObject({
      conclusion: 'action_required',
      title: 'Native stack needed',
    })
  })
})
