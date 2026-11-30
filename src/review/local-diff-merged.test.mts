import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { createGhPrepareIo } from './prepare-io.mts'

let root: string
let dir: string
let origin: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'merged-base-'))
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

/** `main` with one commit, and a pull request branch with one commit that adds `feature.txt`. */
async function pull() {
  await git('init', '-q', '-b', 'main')
  await commit('base.txt', 'base\n')
  const base = await sha('HEAD')
  await runGit(['clone', '-q', '--bare', dir, origin])
  await git('remote', 'add', 'origin', origin)
  await git('checkout', '-q', '-b', 'pr')
  await commit('feature.txt', 'a\nb\n')
  const head = await sha('HEAD')
  await git('checkout', '-q', 'main')
  return { base, head }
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

describe('a merged pull request', () => {
  it('keeps its real diff after a merge-commit merge, against the base at merge time', async () => {
    const { base, head } = await pull()
    await git('merge', '-q', '--no-ff', '-m', 'merge pr', 'pr')
    await git('push', '-q', 'origin', 'main', 'pr')
    const io = prepareIo(base, head)
    expect(await io.base(dir)).toBe(base)
    expect((await io.files(dir)).map((file) => file.path)).toEqual(['feature.txt'])
    expect(await io.diff(dir)).toContain('feature.txt')
  })

  it('keeps its real diff after a squash merge, against the base branch tip', async () => {
    const { base, head } = await pull()
    await git('merge', '-q', '--squash', 'pr')
    await git('commit', '-q', '-m', 'squash pr')
    const tip = await sha('HEAD')
    await git('push', '-q', 'origin', 'main', 'pr')
    const io = prepareIo(base, head)
    expect(await io.base(dir)).toBe(tip)
    expect((await io.files(dir)).map((file) => file.path)).toEqual(['feature.txt'])
    expect(await io.diff(dir)).toContain('feature.txt')
  })
})
