import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { changeFacts } from '../run/facts.mts'
import { localDiffBetween } from './local-diff.mts'
import { createGhPrepareIo } from './prepare-io.mts'

let root: string
let dir: string
let origin: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'stale-base-'))
  dir = join(root, 'work')
  origin = join(root, 'origin.git')
  mkdirSync(dir)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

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

/**
 * `main` at a stale commit, then two more main commits, and a pull request branch rebased onto the
 * new tip with one commit that adds a file and moves another with an edit. Returns the stale base,
 * the base branch tip and the head.
 */
async function rebasedPull() {
  await git('init', '-q', '-b', 'main')
  await commit('moved-from.txt', 'one\ntwo\nthree\n')
  const stale = await sha('HEAD')
  await runGit(['clone', '-q', '--bare', dir, origin])
  await git('remote', 'add', 'origin', origin)
  await commit('main-1.txt', 'main one\n')
  await commit('main-2.txt', 'main two\n')
  const tip = await sha('HEAD')
  await git('checkout', '-q', '-b', 'pr')
  await commit('feature.txt', 'a\nb\nc\n')
  await git('mv', 'moved-from.txt', 'moved-to.txt')
  writeFileSync(join(dir, 'moved-to.txt'), 'one\ntwo\nthree\nfour\n')
  await git('commit', '-q', '-am', 'move')
  const head = await sha('HEAD')
  await git('push', '-q', 'origin', 'main', 'pr')
  return { stale, tip, head }
}

function prepareIo(baseRefOid: string, headRefOid: string) {
  const run = async (args: readonly string[]) => {
    if (args[1] === 'view') return JSON.stringify({ baseRefOid, baseRefName: 'main', headRefOid })
    throw new Error(`GitHub must not be asked: ${args.join(' ')}`)
  }
  return createGhPrepareIo(
    { repo: 'o/r', pr: 7 },
    run,
    runGit,
    async () => undefined,
    undefined,
    '/nowhere',
  )
}

describe('a pull request rebased onto a newer base branch than GitHub reports', () => {
  it('lists and diffs only the head commits, as the hold facts count them', async () => {
    const { stale, tip, head } = await rebasedPull()
    const io = prepareIo(stale, head)

    expect(await io.base(dir)).toBe(tip)
    const files = await io.files(dir)
    expect(files).toEqual([
      { path: 'feature.txt', lines: 3 },
      { path: 'moved-to.txt', lines: 1, renamed: true },
    ])
    expect(changeFacts(files, 'dev')).toMatchObject({ files: 1, lines: 4 })
    const diff = await io.diff(dir)
    expect(diff).toContain('feature.txt')
    expect(diff).not.toContain('main-1.txt')
    expect(diff).not.toContain('main-2.txt')
  })

  it('shows main commits as the pull request own when the stale base is diffed', async () => {
    const { stale, head } = await rebasedPull()
    expect(await localDiffBetween(runGit, dir, stale, head)).toContain('main-1.txt')
  })

  it('keeps the same merge base when the reported base is already the tip', async () => {
    const { tip, head } = await rebasedPull()
    const io = prepareIo(tip, head)
    expect(await io.base(dir)).toBe(tip)
    expect((await io.files(dir)).map((file) => file.path)).toEqual(['feature.txt', 'moved-to.txt'])
  })

  it('keeps the reported base when the branch tip does not descend from it', async () => {
    const { head } = await rebasedPull()
    await git('checkout', '-q', '--orphan', 'other')
    await git('rm', '-q', '-rf', '.')
    await commit('other.txt', 'other\n')
    const unrelated = await sha('HEAD')
    await git('push', '-q', 'origin', 'other')
    const io = prepareIo(unrelated, head)
    // With no merge base the local diff fails and falls back to GitHub's, so no local base is
    // given and the context keeps the reported one.
    expect(await io.base(dir)).toBeUndefined()
  })

  it('has no effective base without a checkout', async () => {
    const { stale, head } = await rebasedPull()
    expect(await prepareIo(stale, head).base()).toBeUndefined()
  })
})
