import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { ownChange } from './own-change.mts'
import type { RunTextCommand } from '../gh-cli/index.mts'

let dir: string
/** The tip of `main` when the pull request was reviewed. */
let reviewedBaseSha: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'own-change-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const IDENTITY = [
  '-c',
  'user.name=t',
  '-c',
  'user.email=t@example.test',
  '-c',
  'commit.gpgsign=false',
]
const git = (...args: string[]) => runGit(['-C', dir, ...IDENTITY, ...args])
const sha = async (ref: string) => (await git('rev-parse', ref)).trim()
async function commit(name: string, text: string) {
  writeFileSync(join(dir, name), text)
  await git('add', name)
  await git('commit', '-q', '-m', name)
}

const lines = (...text: string[]) => `${text.join('\n')}\n`
const FEATURE = lines('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')

/** `main` with `feature.txt`, and `pr` with one commit that edits line b; returns the reviewed head. */
async function reviewedPr() {
  await git('init', '-q', '-b', 'main')
  await commit('feature.txt', FEATURE)
  await commit('shared.txt', lines('one', 'two', 'three'))
  await git('checkout', '-q', '-b', 'pr')
  await commit('feature.txt', FEATURE.replace('b', 'B'))
  reviewedBaseSha = await sha('main')
  return sha('pr')
}

/** Rewrites `pr` as a fresh branch from the tip of `main`, as a rebase does, with `edit` as its content. */
async function rewrite(edit: (text: string) => string) {
  await git('checkout', '-q', '-B', 'pr', 'main')
  await commit('feature.txt', edit(FEATURE))
}

describe('ownChange', () => {
  it('lists only how the pull request changed, not what the rebase brought in from the base', async () => {
    const reviewedSha = await reviewedPr()
    await git('checkout', '-q', 'main')
    await commit('shared.txt', lines('one', 'TWO', 'three'))
    await rewrite((text) => text.replace('b', 'B').replace('g', 'G'))
    const result = await ownChange(runGit, dir, {
      reviewedSha,
      reviewedBaseSha,
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    if (!('change' in result)) throw new Error(result.problem)
    expect(result.change.files).toEqual([{ path: 'feature.txt', lines: 2 }])
    expect(result.change.patch).toContain('-g\n+G')
    expect(result.change.patch).not.toContain('shared.txt')
    expect(await git('show', `${result.change.tree}:shared.txt`)).toContain('TWO')
  })

  it('has no change when the rewrite keeps the pull request the same', async () => {
    const reviewedSha = await reviewedPr()
    await git('checkout', '-q', 'main')
    await commit('shared.txt', lines('one', 'TWO', 'three'))
    await rewrite((text) => text.replace('b', 'B'))
    const result = await ownChange(runGit, dir, {
      reviewedSha,
      reviewedBaseSha,
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    expect(result).toMatchObject({ change: { files: [], patch: '' } })
  })

  it('names the conflict when the reviewed change does not apply to the new fork point', async () => {
    const reviewedSha = await reviewedPr()
    await git('checkout', '-q', 'main')
    await commit('feature.txt', FEATURE.replace('b', 'main'))
    await rewrite((text) => text.replace('b', 'both'))
    const result = await ownChange(runGit, dir, {
      reviewedSha,
      reviewedBaseSha,
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    expect(result).toMatchObject({ problem: expect.stringContaining('without conflicts') })
  })

  it.each(['installed', 'missing'])(
    'merges as text when the configured merge driver is %s',
    async (program) => {
      const reviewedSha = await reviewedPr()
      await git('checkout', '-q', 'main')
      await commit('.gitattributes', 'feature.txt merge=custom\n')
      await commit('feature.txt', FEATURE.replace('h', 'main'))
      await rewrite((text) => text.replace('b', 'B').replace('h', 'main'))
      const marker = join(dir, '.git', 'driver-ran')
      const driver =
        program === 'installed' ? `touch "${marker}"` : 'code-reviewer-test-missing-driver %O %A %B'
      await git('config', 'merge.custom.driver', driver)
      const result = await ownChange(runGit, dir, {
        reviewedSha,
        reviewedBaseSha,
        baseSha: await sha('main'),
        headSha: await sha('pr'),
      })
      expect(result).toMatchObject({ change: { files: [], patch: '' } })
      expect(existsSync(marker)).toBe(false)
    },
  )

  it('reports a problem, and runs no driver, when a driver name holds "="', async () => {
    const reviewedSha = await reviewedPr()
    await git('checkout', '-q', 'main')
    await commit('.gitattributes', 'feature.txt merge=a=b\n')
    await commit('feature.txt', FEATURE.replace('h', 'main'))
    await rewrite((text) => text.replace('b', 'B').replace('h', 'main'))
    const marker = join(dir, '.git', 'driver-ran')
    await git('config', 'merge.a=b.driver', `touch "${marker}"`)
    const result = await ownChange(runGit, dir, {
      reviewedSha,
      reviewedBaseSha,
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    expect(result).toEqual({ problem: expect.stringContaining('name with "="') })
    expect(existsSync(marker)).toBe(false)
  })

  it('reports a reviewed head that is not in the checkout', async () => {
    await reviewedPr()
    const result = await ownChange(runGit, dir, {
      reviewedSha: 'f'.repeat(40),
      reviewedBaseSha,
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    expect(result).toHaveProperty('problem')
  })

  it('treats code the pull request kept from its former base as new, after a retarget', async () => {
    await git('init', '-q', '-b', 'main')
    await commit('feature.txt', FEATURE)
    await git('checkout', '-q', '-b', 'develop')
    await commit('develop.txt', lines('d1', 'd2', 'd3'))
    await git('checkout', '-q', '-b', 'pr')
    await commit('feature.txt', FEATURE.replace('b', 'B'))
    const reviewedSha = await sha('pr')
    reviewedBaseSha = await sha('develop')
    // Retargeted to main: the rewritten branch still carries the develop commit.
    await git('checkout', '-q', '-B', 'pr', 'develop')
    await commit('feature.txt', FEATURE.replace('b', 'B'))
    const result = await ownChange(runGit, dir, {
      reviewedSha,
      reviewedBaseSha,
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    if (!('change' in result)) throw new Error(result.problem)
    expect(result.change.files).toEqual([{ path: 'develop.txt', lines: 3 }])
  })

  it('counts a renamed file by its edits, as the ordinary follow-up does', async () => {
    const reviewedSha = await reviewedPr()
    await git('mv', 'feature.txt', 'moved.txt')
    writeFileSync(join(dir, 'moved.txt'), FEATURE.replace('b', 'B').replace('g', 'G'))
    await git('add', 'moved.txt')
    await git('commit', '-q', '-m', 'move and edit')
    const result = await ownChange(runGit, dir, {
      reviewedSha,
      reviewedBaseSha,
      baseSha: reviewedBaseSha,
      headSha: await sha('pr'),
    })
    if (!('change' in result)) throw new Error(result.problem)
    expect(result.change.files).toEqual([{ path: 'moved.txt', lines: 2, renamed: true }])
  })

  const shas = { reviewedSha: 'a', reviewedBaseSha: 'b', baseSha: 'c', headSha: 'd' }

  it('names a git older than 2.40 as the problem', async () => {
    const old: RunTextCommand = async (args) =>
      args.includes('--version') ? 'git version 2.39.5\n' : ''
    expect(await ownChange(old, dir, shas)).toEqual({
      problem: 'git is older than 2.40 (no merge-tree --merge-base)',
    })
  })

  it('records a git that cannot run at all instead of rejecting', async () => {
    const broken: RunTextCommand = async () => {
      throw new Error('boom\nmore')
    }
    expect(await ownChange(broken, dir, shas)).toEqual({
      problem: "Git could not compute the change to the pull request's own diff: boom",
    })
  })

  it('reports a failure that is not an Error by its text', async () => {
    const odd: RunTextCommand = async () => {
      throw 'plain text' // eslint-disable-line no-throw-literal
    }
    expect(await ownChange(odd, dir, shas)).toEqual({
      problem: "Git could not compute the change to the pull request's own diff: plain text",
    })
  })

  it('reports a merge-tree that prints no tree', async () => {
    const odd: RunTextCommand = async (args) => {
      if (args.includes('--version')) return 'git version 2.53.0\n'
      return args.includes('merge-base') ? 'abc\n' : 'not a tree\n'
    }
    expect(await ownChange(odd, dir, shas)).toEqual({ problem: 'git merge-tree printed no tree.' })
  })

  it('reports a reviewed head or head with no ancestor in its base', async () => {
    const lonely: RunTextCommand = async (args) =>
      args.includes('--version') ? 'git version 2.53.0\n' : args.includes('merge-base') ? '' : ''
    expect(await ownChange(lonely, dir, shas)).toEqual({
      problem: 'The reviewed head or the head shares no ancestor with its base.',
    })
  })
})
