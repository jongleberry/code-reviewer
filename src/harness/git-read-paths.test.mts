import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { request } from './codex-fake-io.mts'
import { readArguments } from './git-read.mts'
import { gitStep, type GitStep } from './git-step.mts'

/** Tracked names that a pattern, a shell or an option parser could read as something else. */
const PATHS = [
  'web/app/(my)/page.tsx',
  'web/app/(my)/[slug]/page.tsx',
  'web/app/[...slug]/page.tsx',
  'web/app/[[...slug]]/page.tsx',
  '$id.tsx',
  'café.ts',
  'émoji 👩\u200d💻.ts',
  '[s]',
  'a*',
  'q?',
  'back\\slash',
  'co:lon',
  '!bang',
  '^caret',
  '#hash',
  '~tilde',
  '{a,b}',
  'a|b&c;d<e>f=g,h%i`j',
  'sp ace',
  'it\'s "quoted"',
]
/** Files a glob reading of `[s]`, `a*` or `q?` would also match. */
const DECOYS = ['s', 'ab', 'qx']

describe('the Git read wrapper on a real checkout', () => {
  let root: ReturnType<typeof mkdtempDisposableSync>
  let step: NonNullable<GitStep>

  const read = (...args: string[]) =>
    execFileSync(step.executable, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const listed = (...args: string[]) =>
    read(...args)
      .split('\0')
      .join('\n')

  beforeAll(() => {
    root = mkdtempDisposableSync(join(tmpdir(), 'review-paths-'))
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', root.path, ...args], { stdio: 'ignore' })
    git('init', '-q')
    git('config', 'core.quotePath', 'false')
    for (const path of [...PATHS, ...DECOYS]) {
      mkdirSync(dirname(join(root.path, path)), { recursive: true })
      writeFileSync(join(root.path, path), `content of ${path}\n`)
    }
    git('add', '-A')
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'initial',
    )
    step = gitStep(request({ cwd: root.path }))!
  })

  afterAll(() => {
    step[Symbol.dispose]()
    root[Symbol.dispose]()
  })

  it.each(PATHS)('reads exactly %s through every command that takes a path', (path) => {
    const content = `content of ${path}\n`
    expect(read('show', `HEAD:${path}`)).toBe(content)
    expect(read('cat-file', '-p', `HEAD:${path}`)).toBe(content)
    expect(read('blame', 'HEAD', '--', path)).toContain(`) ${content}`)
    expect(read('blame', path)).toContain(`) ${content}`)
    // Git C-quotes a name with a quote or backslash in these listings, so count lines.
    const one = (...args: string[]) =>
      listed(...args)
        .trim()
        .split('\n')
    expect(one('ls-files', '--', path)).toHaveLength(1)
    expect(one('ls-tree', '-r', '--name-only', 'HEAD', '--', path)).toHaveLength(1)
    expect(one('log', '--format=%s', '--name-only', 'HEAD', '--', path)).toHaveLength(3)
    expect(one('log', '--follow', '--format=%s', 'HEAD', '--', path)).toEqual(['initial'])
    expect(one('show', '--name-only', '--oneline', 'HEAD', '--', path)).toHaveLength(2)
    expect(read('grep', '-h', '-e', 'content', 'HEAD', '--', path)).toBe(content)
    expect(read('grep', '-h', '-e', 'content', 'HEAD', '--', `:!${path}`)).not.toContain(content)
  })

  it('compares two revisions of one bracketed path, and excludes it', () => {
    const path = 'web/app/(my)/[slug]/page.tsx'
    const empty = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
    const only = read('diff', '--name-only', empty, 'HEAD', '--', path)
    expect(only).toBe(`${path}\n`)
    expect(read('diff', '--name-only', empty, 'HEAD', '--', `:^${path}`)).not.toContain(path)
  })

  it.each(['[x]', 'a?', '*', 'web/app/[slug]/page.tsx'])(
    'fails, rather than matching a pattern, for the missing path %s',
    (path) => {
      expect(() => read('show', `HEAD:${path}`)).toThrow(/bad revision/u)
      expect(() => read('cat-file', '-p', `HEAD:${path}`)).toThrow()
      expect(() => read('blame', 'HEAD', '--', path)).toThrow(/no such path/u)
      expect(listed('ls-tree', '-r', 'HEAD', '--', path)).toBe('')
      expect(listed('ls-files', '--', path)).toBe('')
    },
  )
})

const REFUSED = [
  ['an empty path', ''],
  ['an absolute path', '/etc/passwd'],
  ['a backslash root', '\\etc'],
  ['a parent part', 'a/../../b'],
  ['a parent part after a backslash', 'a\\..\\b'],
  ['a fullwidth parent part', 'a/\uff0e\uff0e/b'],
  ['a parent part with an ignored character', '.\u200c./b'],
  ['a current part', 'a/./b'],
  ['an empty part', 'a//b'],
  ['a trailing slash', 'a/'],
  ['.git', '.git/config'],
  ['.git in another case', 'a/.GiT/config'],
  ['.git with an ignored character', '.g\u200cit/config'],
  ['.git with a byte order mark', '\ufeff.git'],
  ['fullwidth .git', '\uff0egit/config'],
  ['.git with a trailing dot or space', '.git. ./config'],
  ['the NTFS stream of .git', '.git::$INDEX_ALLOCATION/config'],
  ['the NTFS short name of .git', 'GIT~1/config'],
  ['.git after a backslash', 'a\\.git\\config'],
  ['an option', '--output=x'],
  ['pathspec magic', ':(top)a'],
  ['short pathspec magic', ':/a'],
  ['a newline', 'a\nb'],
  ['a NUL', 'a\0b'],
  ['an escape', 'a\u001bb'],
  ['a C1 control', 'a\u0085b'],
  ['a line separator', 'a\u2028b'],
  ['a lone surrogate', 'a\ud800b'],
] as const

describe('readArguments refuses', () => {
  it.each(REFUSED)('%s, wherever a path goes', (_name, path) => {
    const rule = /Paths are exact names|Expected grep pattern/u
    for (const command of ['log', 'show', 'diff', 'ls-files', 'ls-tree', 'blame', 'grep']) {
      const revisions = command === 'diff' ? ['HEAD~', 'HEAD'] : []
      const pattern = command === 'grep' ? ['-e', 'x'] : []
      const head = command === 'ls-tree' ? ['HEAD'] : revisions
      expect(() => readArguments([command, ...pattern, ...head, '--', path])).toThrow(rule)
    }
    for (const command of ['show', 'cat-file'])
      expect(() => readArguments([command, `HEAD:${path}`])).toThrow(rule)
  })

  it('refuses the same paths behind an exclude', () => {
    for (const path of [':!../x', ':!:(top)x', ':^.git', ':!-x'])
      expect(() => readArguments(['ls-files', '--', path])).toThrow(/Paths are exact names/u)
  })
})
