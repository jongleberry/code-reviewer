import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { contentOnDefault, filesByCommit } from './carried-git.mts'

/** A double that answers a file listing, then the comparison against the default branch. */
function fakeGit(listed: string[], differing: string[]) {
  let calls = 0
  return async () => (calls++ === 0 ? listed : differing).join('\0')
}

describe('contentOnDefault', () => {
  it('is false when the commits change no files, or too many to compare', async () => {
    expect(await contentOnDefault(fakeGit([], []), 'origin/main', 'a', 'b')).toBe(false)
    const many = Array.from({ length: 201 }, (_, at) => `f${at}`)
    expect(await contentOnDefault(fakeGit(many, []), 'origin/main', 'a', 'b')).toBe(false)
  })

  it('is true only when none of the changed files differs on the default branch', async () => {
    expect(await contentOnDefault(fakeGit(['a.ts'], []), 'origin/main', 'a', 'b')).toBe(true)
    expect(await contentOnDefault(fakeGit(['a.ts'], ['a.ts']), 'origin/main', 'a', 'b')).toBe(false)
  })
})

describe('with a real repository and names git quotes', () => {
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

  /** `base`, a branch `feature` that adds a non-ASCII and a glob-named file, and the commit the default branch could hold. */
  async function setup() {
    await git('init', '-q', '-b', 'main')
    await commit({ 'base.txt': 'b', 'ab.py': '1' }, 'base')
    const base = await sha('HEAD')
    await git('checkout', '-q', '-b', 'feature')
    await commit({ 'café.py': 'v1', 'a*.py': 'g' }, 'feature')
    return base
  }

  // A caller's environment must not change how names are read.
  describe.each([
    ['unset', undefined],
    ['GIT_LITERAL_PATHSPECS=1', { GIT_LITERAL_PATHSPECS: '1' }],
    ['GIT_LITERAL_PATHSPECS=0', { GIT_LITERAL_PATHSPECS: '0' }],
    ['GIT_NOGLOB_PATHSPECS=1', { GIT_NOGLOB_PATHSPECS: '1' }],
    ['GIT_GLOB_PATHSPECS=1', { GIT_GLOB_PATHSPECS: '1' }],
    ['GIT_ICASE_PATHSPECS=1', { GIT_ICASE_PATHSPECS: '1' }],
  ])('with %s', (_name, env) => {
    const keys = Object.keys(env ?? {})
    beforeEach(() => {
      for (const key of keys) vi.stubEnv(key, (env as Record<string, string>)[key] as string)
    })
    afterEach(() => vi.unstubAllEnvs())

    it('compares a non-ASCII file with the default branch instead of reading no difference', async () => {
      const base = await setup()
      const tip = await sha('feature')
      await git('checkout', '-q', '-b', 'differs', base)
      await commit({ 'café.py': 'other', 'a*.py': 'g' }, 'default changed the file')
      expect(await contentOnDefault(git, 'differs', base, tip)).toBe(false)
    })

    it('is true when the default branch has the same contents, and reads a glob name literally', async () => {
      const base = await setup()
      const tip = await sha('feature')
      await git('checkout', '-q', '-b', 'landed', base)
      // `ab.py` differs from the tip but is not among the changed files: `a*.py` must not match it.
      await commit({ 'café.py': 'v1', 'a*.py': 'g', 'ab.py': '2' }, 'default has the change')
      expect(await contentOnDefault(git, 'landed', base, tip)).toBe(true)
    })

    it('is false when only the glob-named file differs on the default branch', async () => {
      const base = await setup()
      const tip = await sha('feature')
      await git('checkout', '-q', '-b', 'glob', base)
      await commit({ 'café.py': 'v1', 'a*.py': 'other', 'ab.py': '1' }, 'default differs')
      expect(await contentOnDefault(git, 'glob', base, tip)).toBe(false)
    })
  })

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
