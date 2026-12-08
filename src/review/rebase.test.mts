import { describe, expect, it, vi } from 'vitest'

import { commentRebase, findRebaseBlock, rebaseMarker, rebaseStep } from './rebase.mts'

const SHA = 'a'.repeat(40)

type World = {
  pull: Record<string, unknown>
  /** The open pull requests as `fetchOpenPulls` reads them, one JSON line each. */
  open?: Record<string, unknown>[]
  comments?: string
}

function runner(world: World) {
  return vi.fn(async (args: readonly string[]) => {
    const path = args.find((arg) => arg.startsWith('repos/')) ?? ''
    if (path === 'repos/o/r/pulls/5') return JSON.stringify(world.pull)
    if (path === 'repos/o/r') return 'main\n'
    if (path.startsWith('repos/o/r/pulls?')) {
      return (world.open ?? []).map((pull) => JSON.stringify(pull)).join('\n')
    }
    if (path.startsWith('repos/o/r/issues/5/comments?')) return world.comments ?? ''
    return ''
  })
}

const open = (number: number, headRef: string, baseRef: string) => ({
  number,
  title: `pr ${number}`,
  headRef,
  baseRef,
  headSha: SHA,
  headRepo: 'o/r',
})

describe('findRebaseBlock', () => {
  it('blocks a pull request GitHub reports as conflicting', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: false, mergeableState: 'dirty', baseRef: 'main' },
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
      const run = runner({ pull: { state: 'open', baseRef: 'main', ...read } })
      await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
    }
  })

  it('blocks a lone pull request whose base is not the default branch', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: true, mergeableState: 'clean', baseRef: 'old' },
      open: [open(5, 'topic', 'old')],
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toEqual({
      reason: 'stack',
      defaultBranch: 'main',
      branch: 'old',
    })
  })

  it('blocks a stack whose bottom pull request does not target the default branch', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: true, mergeableState: 'clean', baseRef: 'a' },
      open: [open(4, 'a', 'gone'), open(5, 'b', 'a')],
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toMatchObject({
      reason: 'stack',
      branch: 'gone',
    })
  })

  it('reviews a stacked pull request whose bottom targets the default branch', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: true, mergeableState: 'clean', baseRef: 'a' },
      open: [open(4, 'a', 'main'), open(5, 'b', 'a')],
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('reviews a stack whose chain reaches the default branch below a backport', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: true, mergeableState: 'clean', baseRef: 'a' },
      open: [open(10, 'main', 'release'), open(4, 'a', 'main'), open(5, 'b', 'a')],
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('does not decline for a stack when the pull request is not among the open ones', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: true, mergeableState: 'clean', baseRef: 'a' },
      open: [open(4, 'a', 'main')],
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('checks a stacked pull request for conflicts with its own base', async () => {
    const run = runner({
      pull: { state: 'open', mergeable: false, mergeableState: 'dirty', baseRef: 'a' },
      open: [open(4, 'a', 'main'), open(5, 'b', 'a')],
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toMatchObject({
      reason: 'conflict',
      branch: 'a',
    })
  })

  it('leaves a merged or closed pull request alone', async () => {
    const run = runner({
      pull: { state: 'closed', mergeable: false, mergeableState: 'dirty', baseRef: 'old' },
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })

  it('reviews when GitHub cannot be read', async () => {
    const run = vi.fn(async () => {
      throw new Error('502')
    })
    await expect(findRebaseBlock(run, 'o/r', 5)).resolves.toBeUndefined()
  })
})

describe('commentRebase', () => {
  const block = { reason: 'conflict', defaultBranch: 'main', branch: 'main' } as const

  it('posts one comment that carries the marker for the head and reason', async () => {
    const run = runner({ pull: {} })
    await expect(commentRebase(run, 'o/r', 5, SHA, block, 'bot')).resolves.toBe(true)
    const post = run.mock.calls.map(([args]) => args).find((args) => args.includes('POST'))
    expect(post).toContain('repos/o/r/issues/5/comments')
    expect(post?.find((arg) => arg.startsWith('body='))).toContain(rebaseMarker(SHA, 'conflict'))
  })

  it('does not post the same head and reason twice', async () => {
    const run = runner({ pull: {}, comments: '123\n' })
    await expect(commentRebase(run, 'o/r', 5, SHA, block, 'bot')).resolves.toBe(false)
    expect(run.mock.calls.some(([args]) => args.includes('POST'))).toBe(false)
  })
})

describe('the stack comment and check', () => {
  const block = { reason: 'stack', defaultBranch: 'main', branch: 'old' } as const

  it('tells the author to retarget the stack and marks the head and reason', async () => {
    const run = runner({ pull: {} })
    await expect(commentRebase(run, 'o/r', 5, SHA, block, undefined)).resolves.toBe(true)
    const post = run.mock.calls.map(([args]) => args).find((args) => args.includes('POST'))
    const body = post?.find((arg) => arg.startsWith('body=')) ?? ''
    expect(body).toContain('targets `old`, not `main`')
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
})
