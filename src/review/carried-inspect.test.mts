import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { inspectCarried, type CarriedArgs } from './carried-inspect.mts'

let root: string
let dir: string
let origin: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'carried-'))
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
async function commit(name: string, text: string, message = name) {
  writeFileSync(join(dir, name), text)
  await git('add', name)
  await git('commit', '-q', '-m', message)
}
const BASE_TEXT = 'one\ntwo\nthree\n'

/** `main` with one commit, cloned to a bare `origin` whose HEAD is `main`. */
async function start() {
  await git('init', '-q', '-b', 'main')
  await commit('base.txt', BASE_TEXT)
  await runGit(['clone', '-q', '--bare', dir, origin])
  await git('remote', 'add', 'origin', origin)
  await git('fetch', '-q', 'origin')
  await git('remote', 'set-head', 'origin', 'main')
}
/** Adds `count` empty commits on `branch` in one git process, instead of one `git commit` each. */
async function addEmptyCommits(branch: string, count: number) {
  const lines: string[] = []
  for (let at = 0; at < count; at += 1) {
    const message = `c${at}`
    lines.push(
      `commit refs/heads/${branch}`,
      'committer t <t@example.test> 0 +0000',
      `data ${message.length}`,
      message,
      ...(at === 0 ? [`from ${await sha(branch)}`] : []),
      '',
    )
  }
  execFileSync('git', ['-C', dir, 'fast-import', '--quiet'], { input: `${lines.join('\n')}\n` })
}
const push = (branch: string) => git('push', '-q', 'origin', branch)

async function args(over: Partial<CarriedArgs> = {}): Promise<CarriedArgs> {
  return {
    baseSha: await sha('main'),
    headSha: await sha('HEAD'),
    baseRef: 'main',
    parents: [],
    others: [],
    ...over,
  }
}
const inspect = async (over: Partial<CarriedArgs> = {}) =>
  inspectCarried(runGit, dir, await args(over))

describe('inspectCarried', () => {
  it('finds nothing carried in an ordinary pull request', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('feature.txt', 'feature\n')
    expect(await inspect()).toEqual({
      commits: [],
      commitsInRange: 1,
      files: [],
      filesTotal: 0,
      defaultBranch: 'main',
      base: 'default',
      problems: [],
    })
  })

  it('finds a commit the default branch already has as the same patch, and the file only it touches', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('landed.txt', 'landed\n', 'landed elsewhere')
    const picked = await sha('pr')
    await commit('own.txt', 'own\n')
    await git('checkout', '-q', 'main')
    await commit('other.txt', 'other\n')
    const forkBase = await sha('main~1')
    await git('cherry-pick', picked)
    await push('main')
    await git('checkout', '-q', 'pr')
    const found = await inspect({ baseSha: forkBase })
    expect(found.commits).toEqual([
      { sha: picked, subject: 'landed elsewhere', home: { kind: 'default' }, how: 'patch' },
    ])
    expect(found.commitsInRange).toBe(2)
    expect(found.files).toEqual(['landed.txt'])
  })

  it('does not call a file carried when an own commit touches it too', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('shared.txt', 'a\n', 'landed elsewhere')
    const picked = await sha('pr')
    await commit('shared.txt', 'a\nb\n', 'own change')
    await git('checkout', '-q', 'main')
    await commit('other.txt', 'other\n')
    const forkBase = await sha('main~1')
    await git('cherry-pick', picked)
    await push('main')
    await git('checkout', '-q', 'pr')
    const found = await inspect({ baseSha: forkBase })
    expect(found.commits.map((entry) => entry.sha).length).toBe(1)
    expect(found.files).toEqual([])
  })

  it('finds commits that are ancestors of the default branch behind a stale base', async () => {
    await start()
    await git('checkout', '-q', '-b', 'parent')
    await commit('parent.txt', 'parent\n')
    await push('parent')
    await git('checkout', '-q', '-b', 'child')
    await commit('child.txt', 'child\n')
    await git('checkout', '-q', 'main')
    await git('merge', '-q', '--no-ff', '-m', 'land parent', 'parent')
    await push('main')
    await git('checkout', '-q', 'child')
    const found = await inspect({ baseSha: await sha('main~1'), baseRef: 'parent' })
    expect(found.commits).toHaveLength(1)
    expect(found.commits[0]).toMatchObject({ subject: 'parent.txt', how: 'ancestor' })
    expect(found.base).toBe('present')
  })

  it('proves a squash-merged parent by file contents and names every commit it covers', async () => {
    await start()
    await git('checkout', '-q', '-b', 'parent')
    await commit('one.txt', '1\n', 'parent one')
    await commit('one.txt', '1\n2\n', 'parent two')
    await push('parent')
    await git('checkout', '-q', '-b', 'child')
    await commit('child.txt', 'child\n', 'child own')
    await git('checkout', '-q', 'main')
    writeFileSync(join(dir, 'one.txt'), '1\n2\n')
    await git('add', 'one.txt')
    await git('commit', '-q', '-m', 'parent (#1)')
    await push('main')
    await git('checkout', '-q', 'child')
    const found = await inspect({ baseSha: await sha('main'), baseRef: 'parent' })
    expect(found.commits.map((entry) => [entry.subject, entry.how])).toEqual([
      ['parent one', 'content'],
      ['parent two', 'content'],
    ])
    expect(found.commitsInRange).toBe(3)
    expect(found.files).toEqual(['one.txt'])
    expect(found.base).toBe('present')
  })

  /** `child`, on top of a two-commit parent that `main` holds as one squash commit. */
  async function squashedParent() {
    await start()
    await git('checkout', '-q', '-b', 'child')
    await commit('base.txt', `zero\n${BASE_TEXT}`, 'parent one')
    await commit('two.txt', '2\n', 'parent two')
    await commit('child.txt', 'child\n', 'child own')
    await git('checkout', '-q', 'main')
    await git('checkout', 'child', '--', 'base.txt', 'two.txt')
    await git('commit', '-q', '-m', 'parent (#1)')
  }
  const subjects = (found: { commits: { subject: string }[] }) =>
    found.commits.map((entry) => entry.subject)

  it('proves a squash-merged parent when the default branch edited other lines of its files afterwards', async () => {
    await squashedParent()
    await commit('base.txt', `zero\n${BASE_TEXT}later\n`)
    await push('main')
    await git('checkout', '-q', 'child')
    const found = await inspect()
    expect(subjects(found)).toEqual(['parent one', 'parent two'])
    expect(found.files).toEqual(['base.txt', 'two.txt'])
  })

  it('claims only what still merges cleanly when the default branch edited a file the parent added', async () => {
    await squashedParent()
    await commit('two.txt', '2\nlater\n')
    await push('main')
    await git('checkout', '-q', 'child')
    expect(subjects(await inspect())).toEqual(['parent one'])
  })

  it('claims nothing of a squash merge the default branch reverted', async () => {
    await squashedParent()
    await git('revert', '--no-edit', 'HEAD')
    await push('main')
    await git('checkout', '-q', 'child')
    expect(subjects(await inspect())).toEqual([])
  })

  it('does not take an edit that a merge driver dropped as landed', async () => {
    await start()
    await commit('.gitattributes', 'base.txt merge=union\n')
    await git('checkout', '-q', '-b', 'pr')
    await commit('base.txt', 'one\nthree\n', 'delete two')
    await git('checkout', '-q', 'main')
    await commit('base.txt', 'one\nchanged\nthree\n')
    await push('main')
    await git('checkout', '-q', 'pr')
    expect(subjects(await inspect())).toEqual([])
  })

  it('keeps a file as the pull request own when a merge commit edited it', async () => {
    await squashedParent()
    await commit('base.txt', `zero\n${BASE_TEXT}later\n`)
    await push('main')
    const base = await sha('main~2')
    await git('checkout', '-q', 'child')
    await git('merge', '-q', '--no-commit', 'main')
    await commit('base.txt', `zero\n${BASE_TEXT}later\nown edit\n`, 'merge main')
    const found = await inspect({ baseSha: base })
    expect(subjects(found)).toContain('parent one')
    expect(found.files).not.toContain('base.txt')
    expect(found.files).toContain('two.txt')
  })

  it.each([
    ['an ordinary merge', [], ['base.txt', 'two.txt']],
    // `-s ours` keeps the branch's `base.txt` and drops what the default branch added to it.
    ['a merge that keeps the branch copy', ['-s', 'ours'], ['two.txt']],
  ])('keeps a file carried only when no side is dropped: %s', async (_name, strategy, files) => {
    await squashedParent()
    await commit('base.txt', `zero\n${BASE_TEXT}later\n`)
    await push('main')
    await git('checkout', '-q', 'child')
    await git('merge', '-q', ...strategy, '-m', 'merge main', 'main')
    const found = await inspect({ baseSha: await sha('main~2') })
    expect(subjects(found)).toContain('parent one')
    expect(found.files).toEqual(files)
  })

  it('skips no file but keeps the commits and the base when git cannot redo a merge', async () => {
    await squashedParent()
    await push('main')
    await git('checkout', '-q', 'child')
    await git('merge', '-q', '-m', 'merge main', 'main')
    // git 2.40 rejects `--attr-source`; the version also turns squash-merge detection off.
    const old = async (argv: string[]) => {
      if (argv.includes('--version')) return 'git version 2.40.0'
      if (argv.some((arg) => arg.startsWith('--attr-source'))) throw new Error('unknown option')
      return runGit(argv)
    }
    const found = await inspectCarried(old, dir, await args({ baseRef: 'deleted-parent' }))
    expect(found.base).toBe('missing')
    expect(found.defaultBranch).toBe('main')
    expect(found.files).toEqual([])
    expect(found.problems).toContain(
      'Git could not check the merge commits, so no file is skipped: unknown option',
    )
  })

  it('keeps the carried commits when git cannot redo a merge', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('landed.txt', 'landed\n', 'landed elsewhere')
    const picked = await sha('pr')
    await git('checkout', '-q', 'main')
    await commit('other.txt', 'other\n')
    await git('cherry-pick', picked)
    await push('main')
    await git('checkout', '-q', 'pr')
    await git('merge', '-q', '-m', 'merge main', 'main')
    const broken = async (argv: string[]) => {
      if (argv.includes('merge-tree') && argv.includes('--name-only')) throw new Error('boom')
      return runGit(argv)
    }
    const found = await inspectCarried(broken, dir, await args({ baseSha: await sha('main~2') }))
    expect(subjects(found)).toContain('landed elsewhere')
    expect(found.files).toEqual([])
    expect(found.filesTotal).toBe(0)
  })

  it('keeps a file carried when a clean merge combines edits of both sides', async () => {
    await start()
    await git('checkout', '-q', '-b', 'older')
    await commit('base.txt', `zero\n${BASE_TEXT}`, 'older change')
    const older = await sha('older')
    await git('checkout', '-q', '-b', 'pr', 'main')
    await commit('own.txt', 'own\n')
    await git('cherry-pick', older)
    await git('checkout', '-q', 'main')
    await commit('base.txt', `${BASE_TEXT}later\n`)
    await push('main')
    await git('checkout', '-q', 'pr')
    await git('merge', '-q', '-m', 'merge main', 'main')
    const found = await inspect({ others: [{ number: 3, headSha: older }] })
    expect(subjects(found)).toEqual(['older change'])
    expect(found.files).toEqual(['base.txt'])
  })

  it('does not call a commit that changes no file carried', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await git('commit', '-q', '--allow-empty', '-m', 'empty')
    await commit('feature.txt', 'feature\n')
    expect(subjects(await inspect())).toEqual([])
  })

  it('leaves out a commit that a merge brought in beside the squash-merged ones', async () => {
    await start()
    const at = async (branch: string, name: string, date: string) => {
      await git('checkout', '-q', '-b', branch, 'main')
      vi.stubEnv('GIT_COMMITTER_DATE', date)
      await commit(name, `${name}\n`)
      vi.unstubAllEnvs()
    }
    // git lists the older commit first, so `side.txt` comes before the commit that landed.
    await at('side', 'side.txt', '2026-01-01T00:00:00Z')
    await at('child', 'parent.txt', '2026-01-02T00:00:00Z')
    await git('merge', '-q', '--no-ff', '-m', 'merge side', 'side')
    await git('checkout', '-q', 'main')
    await git('checkout', 'child', '--', 'parent.txt')
    await git('commit', '-q', '-m', 'parent (#1)')
    await commit('later.txt', 'later\n')
    await push('main')
    await git('checkout', '-q', 'child')
    expect(subjects(await inspect({ baseSha: await sha('main~2') }))).toEqual(['parent.txt'])
  })

  it('says squash merges are not detected when git is too old', async () => {
    await squashedParent()
    await push('main')
    await git('checkout', '-q', 'child')
    const old = async (argv: string[]) =>
      argv.includes('--version') ? 'git version 2.40.0' : runGit(argv)
    const found = await inspectCarried(old, dir, await args())
    expect(found.commits).toEqual([])
    expect(found.problems.join(' ')).toContain('older than 2.41')
  })

  it('leaves a commit as the pull request own when the default branch holds different contents', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('one.txt', '1\n')
    await git('checkout', '-q', 'main')
    await commit('one.txt', 'different\n')
    await push('main')
    await git('checkout', '-q', 'pr')
    const found = await inspect({ baseSha: await sha('main~1') })
    expect(found.commits).toEqual([])
  })

  it('counts a stack parent by shared commit or patch, and an older pull request by patch only', async () => {
    await start()
    await git('checkout', '-q', '-b', 'parent')
    await commit('parent.txt', 'parent\n')
    const parentHead = await sha('parent')
    await git('checkout', '-q', '-b', 'child')
    await commit('child.txt', 'child\n')
    await git('checkout', '-q', '-b', 'other', 'main')
    await commit('twin.txt', 'twin\n', 'twin')
    const twin = await sha('other')
    await git('checkout', '-q', 'child')
    await git('cherry-pick', twin)
    const found = await inspect({
      parents: [{ number: 5, headSha: parentHead }],
      others: [
        { number: 3, headSha: twin },
        { number: 4, headSha: await sha('child~1') },
      ],
    })
    expect(found.commits.map((entry) => [entry.subject, entry.home, entry.how])).toEqual([
      ['parent.txt', { kind: 'pull', number: 5 }, 'ancestor'],
      ['twin', { kind: 'pull', number: 3 }, 'patch'],
    ])
    expect(found.commits).toHaveLength(2)
  })

  it('records a fetch that fails and still compares what is present', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('feature.txt', 'feature\n')
    const found = await inspect({
      parents: [{ number: 9, headSha: await sha('main') }],
      others: [{ number: 8, headSha: 'f'.repeat(40) }],
    })
    expect(found.problems.some((problem) => problem.includes('#8'))).toBe(true)
    expect(found.commits).toEqual([])
  })

  it('says the base branch is gone when origin has no such branch, and unknown when it cannot ask', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('feature.txt', 'feature\n')
    expect((await inspect({ baseRef: 'deleted-parent' })).base).toBe('missing')
    await git('remote', 'set-url', 'origin', join(root, 'nowhere.git'))
    expect((await inspect({ baseRef: 'deleted-parent' })).base).toBe('unknown')
    expect((await inspect({ baseRef: null })).base).toBe('none')
  })

  it('works without an origin/HEAD: nothing is compared against a default branch', async () => {
    await git('init', '-q', '-b', 'main')
    await commit('base.txt', BASE_TEXT)
    await git('checkout', '-q', '-b', 'pr')
    await commit('feature.txt', 'feature\n')
    const found = await inspect({ baseSha: await sha('main') })
    expect(found).toMatchObject({ commits: [], defaultBranch: null, commitsInRange: 1 })
  })

  it('reports an unfetchable default branch as a problem', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await commit('feature.txt', 'feature\n')
    await git('remote', 'set-url', 'origin', join(root, 'nowhere.git'))
    const found = await inspect()
    expect(found.problems[0]).toContain('default branch could not be fetched')
    expect(found.defaultBranch).toBe('main')
  })

  it('treats unrelated histories as the pull request own, with the reason', async () => {
    await start()
    await git('checkout', '-q', '--orphan', 'island')
    await commit('island.txt', 'island\n')
    const found = await inspect({ baseSha: await sha('main') })
    expect(found.commits).toEqual([])
    expect(found.problems).toContain('The base and the head share no ancestor.')
  })

  it('compares nothing in a range over the cap', async () => {
    await start()
    await git('checkout', '-q', '-b', 'pr')
    await addEmptyCommits('pr', 201)
    const found = await inspect()
    expect(found.commits).toEqual([])
    expect(found.problems.join(' ')).toContain('More than 200 commits')
  })

  it('reports git failing as a problem and claims nothing', async () => {
    await start()
    const broken = async (argv: string[]) => {
      if (argv.includes('log')) throw new Error('boom\nsecond line')
      return runGit(argv)
    }
    const found = await inspectCarried(broken, dir, await args())
    expect(found.commits).toEqual([])
    expect(found.problems).toContain('Git could not find carried commits: boom')
  })

  it('reports a thrown non-error as its text', async () => {
    await start()
    const broken = async (argv: string[]): Promise<string> => {
      if (argv.includes('log')) throw 'plain text'
      return runGit(argv)
    }
    const found = await inspectCarried(broken, dir, await args())
    expect(found.problems).toContain('Git could not find carried commits: plain text')
  })

  it('names no default branch when over the cap in a clone that does not know it', async () => {
    await git('init', '-q', '-b', 'main')
    await commit('base.txt', BASE_TEXT)
    const base = await sha('main')
    await addEmptyCommits('main', 201)
    const found = await inspect({ baseSha: base })
    expect(found).toMatchObject({ commits: [], defaultBranch: null })
    expect(found.problems.join(' ')).toContain('More than 200 commits')
  })
})
