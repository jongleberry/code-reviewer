import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runGit } from '../gh-cli/index.mts'
import { createGhPrepareIo } from './prepare-io.mts'

let root: string
let dir: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'local-compare-'))
  dir = join(root, 'work')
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
async function commit(files: Record<string, string | Buffer>, message: string) {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  await git('add', '-A')
  await git('commit', '-q', '-m', message)
  return sha('HEAD')
}

/** The compare API's answer, and every `gh` call made. */
function prepareIo(api: Record<string, unknown> = { status: 'from-github', files: [] }) {
  const asked: string[][] = []
  const run = async (args: readonly string[]) => {
    asked.push([...args])
    return JSON.stringify(api)
  }
  const io = createGhPrepareIo(
    { repo: 'o/r', pr: 7 },
    run,
    runGit,
    async () => undefined,
    undefined,
    '/nowhere',
  )
  return { io, asked }
}

const OLD = 'one\ntwo\nthree\nfour\nfive\nsix\n'

describe('compare from the clone', () => {
  it('reads an ahead range locally: edits, additions, a rename and a binary file', async () => {
    await git('init', '-q', '-b', 'main')
    const base = await commit({ 'a.ts': 'a\nb\n', 'old.ts': OLD }, 'base')
    await git('mv', 'old.ts', 'new.ts')
    const head = await commit(
      { 'a.ts': 'a\nB\n', 'b.ts': 'x\ny\n', 'bin.dat': Buffer.from([0, 1, 2]) },
      'head',
    )
    const { io, asked } = prepareIo()
    const since = await io.compare(base, head, [], dir)
    expect(since.status).toBe('ahead')
    expect(since.paths.toSorted()).toEqual(['a.ts', 'b.ts', 'bin.dat', 'new.ts'])
    // a.ts: one line out, one in; b.ts: two in; the rename and the binary file count none.
    expect(since.lines).toBe(4)
    expect(since.truncated).toBeUndefined()
    expect(asked).toEqual([])
    expect(io.localProblems?.()).toEqual([])
  })

  it('reads identical, behind and diverged as GitHub does, listing only the head side', async () => {
    await git('init', '-q', '-b', 'main')
    const fork = await commit({ 'a.ts': 'a\n' }, 'fork')
    const later = await commit({ 'b.ts': 'b\n' }, 'later')
    await git('checkout', '-q', '-b', 'side', fork)
    const side = await commit({ 'c.ts': 'c\n' }, 'side')
    const { io, asked } = prepareIo()
    expect(await io.compare(fork, fork, [], dir)).toMatchObject({ status: 'identical', paths: [] })
    expect(await io.compare(later, fork, [], dir)).toMatchObject({ status: 'behind', paths: [] })
    expect(await io.compare(later, side, [], dir)).toMatchObject({
      status: 'diverged',
      paths: ['c.ts'],
      lines: 1,
    })
    expect(asked).toEqual([])
  })

  it('asks GitHub, with no problem, when the clone lacks a commit', async () => {
    await git('init', '-q', '-b', 'main')
    const head = await commit({ 'a.ts': 'a\n' }, 'head')
    const { io, asked } = prepareIo()
    const gone = 'f'.repeat(40)
    expect((await io.compare(gone, head, [], dir)).status).toBe('from-github')
    expect(asked).toEqual([['api', `repos/o/r/compare/${gone}...${head}`]])
    expect(io.localProblems?.()).toEqual([])
  })

  it('asks GitHub once and says why when the clone cannot be read', async () => {
    const { io, asked } = prepareIo()
    expect((await io.compare('a'.repeat(40), 'b'.repeat(40), [], dir)).status).toBe('from-github')
    expect(asked).toHaveLength(1)
    expect(io.localProblems?.()).toEqual([
      expect.stringContaining("the local compare failed, so GitHub's was used"),
    ])
  })

  it('asks GitHub when there is no clone', async () => {
    const { io, asked } = prepareIo()
    expect((await io.compare('a'.repeat(40), 'b'.repeat(40))).status).toBe('from-github')
    expect(asked).toHaveLength(1)
  })
})
