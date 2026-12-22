import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { filesByCommit } from './carried-git.mts'

describe('filesByCommit', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'carried-git-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const identity = [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.test',
    '-c',
    'commit.gpgsign=false',
  ]
  const git = (...args: string[]) => runGit(['-C', dir, ...identity, ...args])
  const sha = async (ref: string) => (await git('rev-parse', ref)).trim()
  async function commit(files: Record<string, string>, message: string) {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    await git('add', '-A')
    await git('commit', '-q', '-m', message)
  }

  /** `base`, a branch `feature` that adds a non-ASCII and a glob-named file, and returns the base commit. */
  async function setup() {
    await git('init', '-q', '-b', 'main')
    await commit({ 'base.txt': 'b', 'ab.py': '1' }, 'base')
    const base = await sha('HEAD')
    await git('checkout', '-q', '-b', 'feature')
    await commit({ 'café.py': 'v1', 'a*.py': 'g' }, 'feature')
    return base
  }

  it('lists raw paths by commit, with an empty list for a commit that changes no file', async () => {
    const base = await setup()
    const first = await sha('feature')
    await git('commit', '-q', '--allow-empty', '-m', 'empty')
    const empty = await sha('feature')
    await commit({ 'café.py': 'v2' }, 'edit')
    const last = await sha('feature')
    expect(await filesByCommit(git, base, 'feature')).toEqual(
      new Map([
        [first, ['a*.py', 'café.py']],
        [empty, []],
        [last, ['café.py']],
      ]),
    )
  })
})
