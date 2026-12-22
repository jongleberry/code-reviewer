import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { filesByCommit, mergeEditedFiles } from './carried-git.mts'

describe('carried git', () => {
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

  /** `pr` and `main`, each with one commit on top of `base`. */
  async function diverge(ours: () => Promise<unknown>, theirs: () => Promise<unknown>) {
    await git('init', '-q', '-b', 'main')
    await commit({ 'kept.bin': '\0base', 'gone.txt': 'base', 'list.txt': 'one\ntwo\n' }, 'base')
    await git('checkout', '-q', '-b', 'pr')
    await ours()
    await git('checkout', '-q', 'main')
    await theirs()
    await git('checkout', '-q', 'pr')
  }
  /** Merges `main`, then commits whatever `resolve` leaves in place of any conflict. */
  async function merge(resolve: () => Promise<unknown>) {
    await git('merge', '-q', '-m', 'merge', 'main').catch(async () => {
      await resolve()
      await git('commit', '-q', '-a', '-m', 'merge')
    })
  }

  it.each([
    [
      'a binary conflict',
      () => commit({ 'kept.bin': '\0ours' }, 'ours'),
      () => commit({ 'kept.bin': '\0theirs' }, 'theirs'),
      () => git('checkout', '--ours', 'kept.bin'),
      'kept.bin',
    ],
    [
      'a file the other side deleted',
      () => commit({ 'gone.txt': 'ours' }, 'ours'),
      async () => git('rm', '-q', 'gone.txt').then(() => git('commit', '-q', '-m', 'theirs')),
      () => git('add', 'gone.txt'),
      'gone.txt',
    ],
    [
      'a file a merge driver combined',
      () => commit({ 'list.txt': 'one\nours\n', '.gitattributes': '*.txt merge=union' }, 'ours'),
      () => commit({ 'list.txt': 'one\ntheirs\n' }, 'theirs'),
      async () => {},
      'list.txt',
    ],
  ])('lists %s as edited by the merge', async (_name, ours, theirs, resolve, file) => {
    await diverge(ours, theirs)
    await merge(resolve)
    expect(await mergeEditedFiles(git, 'main', 'pr')).toEqual([file])
  })

  it('lists every file an octopus merge leaves different from any parent', async () => {
    await diverge(
      () => commit({ 'ours.txt': '1' }, 'ours'),
      () => commit({ 'theirs.txt': '2' }, 'theirs'),
    )
    await git('checkout', '-q', '-b', 'side', 'main~1')
    await commit({ 'side.txt': '3' }, 'side')
    await git('checkout', '-q', 'pr')
    await git('merge', '-q', '-m', 'octopus', 'main', 'side')
    expect((await mergeEditedFiles(git, 'main', 'pr')).toSorted()).toEqual([
      'ours.txt',
      'side.txt',
      'theirs.txt',
    ])
  })
})
