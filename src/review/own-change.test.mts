import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { ownChange } from './own-change.mts'

let dir: string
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
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    if (!('change' in result)) throw new Error(result.problem)
    expect(result.change.files).toEqual([{ path: 'feature.txt', lines: 2 }])
    expect(result.change.patch).toContain('-g\n+G')
    expect(result.change.patch).not.toContain('shared.txt')
    expect(result.change.zeroContext).toContain('@@ -7 +7 @@')
    expect(await git('show', `${result.change.tree}:shared.txt`)).toContain('TWO')
  })

  it('has no change when the rewrite keeps the pull request the same', async () => {
    const reviewedSha = await reviewedPr()
    await git('checkout', '-q', 'main')
    await commit('shared.txt', lines('one', 'TWO', 'three'))
    await rewrite((text) => text.replace('b', 'B'))
    const result = await ownChange(runGit, dir, {
      reviewedSha,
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
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    expect(result).toMatchObject({ problem: expect.stringContaining('without conflicts') })
  })

  it('reports a reviewed head that is not in the checkout', async () => {
    await reviewedPr()
    const result = await ownChange(runGit, dir, {
      reviewedSha: 'f'.repeat(40),
      baseSha: await sha('main'),
      headSha: await sha('pr'),
    })
    expect(result).toHaveProperty('problem')
  })
})
