import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { getDiff } from './diff.mts'
import { pullRepository } from './repo-fake-io.mts'

const BASE = 'b'.repeat(40)
const HEAD = 'a'.repeat(40)
const OLD = 'c'.repeat(40)
const target = { repo: 'o/r', pr: 7 }

let repo: Awaited<ReturnType<typeof pullRepository>>
beforeEach(async () => {
  repo = await pullRepository()
})
afterEach(() => repo.remove())

const config = () => ({ ...target, tree: repo.tree, gh: repo.gh })

/** Rebases `pr` as one commit on an advanced `main`, with `text` as its content. */
async function rebase(text: string, file = 'feature.txt') {
  await repo.git('checkout', '-q', 'main')
  await repo.commit('other.txt', 'from main\n')
  await repo.git('checkout', '-q', '-B', 'pr', 'main')
  if (file !== 'feature.txt') await repo.git('mv', 'feature.txt', file)
  await repo.commit(file, text)
}

describe('getDiff in a checkout', () => {
  it('returns the whole pull request without what the base gained', async () => {
    await repo.git('checkout', '-q', 'main')
    await repo.commit('other.txt', 'from main\n')
    const found = await getDiff(config())
    expect(found).toMatchObject({
      ...target,
      headSha: await repo.sha('pr'),
      baseSha: await repo.sha('main'),
      since: null,
      kind: 'full',
      paths: ['feature.txt'],
      lines: 2,
      sourceLines: 0,
      truncated: false,
      problems: [],
    })
    expect(found.patch).toContain('-b\n+B\n')
  })

  it('returns only the commits after an earlier one, with line numbers when asked', async () => {
    const since = await repo.sha('pr')
    await repo.commit('added.mts', 'export {}\n')
    const found = await getDiff(config(), { since, numbered: true })
    expect(found).toMatchObject({ since, kind: 'ahead', paths: ['added.mts'], sourceLines: 1 })
    expect(found.patch).toMatch(/^ +1 \+export \{\}$/mu)
    expect(found.patch).not.toContain('feature.txt')
  })

  it('fetches a push the checkout does not have yet', async () => {
    const behind = mkdtempSync(join(tmpdir(), 'pr-behind-'))
    try {
      await repo.git('clone', '-q', repo.tree, behind)
      const since = await repo.sha('pr')
      await repo.commit('added.mts', 'export {}\n')
      // The stand-in for GitHub refuses a compare call, so only local git can answer.
      const found = await getDiff({ ...config(), tree: behind }, { since })
      expect(found).toMatchObject({ kind: 'ahead', paths: ['added.mts'], problems: [] })
    } finally {
      rmSync(behind, { recursive: true, force: true })
    }
  })

  it('does not call an unknown commit a rewrite', async () => {
    const found = await getDiff(config(), { since: OLD })
    expect(found.reason).toBe('That commit could not be compared with the head.')
  })

  it('leaves configured generated files out of the line counts', async () => {
    const since = await repo.sha('pr')
    await repo.commit('added.mts', 'export {}\n')
    const found = await getDiff({ ...config(), generatedPaths: ['added.*'] }, { since })
    expect(found).toMatchObject({ paths: ['added.mts'], lines: 0, sourceLines: 0 })
  })

  it('has an empty patch when nothing was pushed', async () => {
    const found = await getDiff(config(), { since: await repo.sha('pr') })
    expect(found).toMatchObject({ kind: 'unchanged', patch: '', paths: [] })
  })

  it('compares the own change of a rebased pull request, without the base commits', async () => {
    const [since, sinceBase] = [await repo.sha('pr'), await repo.sha('main')]
    await rebase('a\nB\nc\nd\ne\nF\n')
    const found = await getDiff(config(), { since, sinceBase })
    expect(found).toMatchObject({ kind: 'rewritten', paths: ['feature.txt'], lines: 2 })
    expect(found.patch).toContain('-f\n+F\n')
    expect(found.patch).not.toContain('+B')
  })

  it('says what a diff across a rebase needs', async () => {
    const since = await repo.sha('pr')
    await rebase('a\nB\nc\nd\ne\nF\n')
    expect(await getDiff(config(), { since })).toMatchObject({
      kind: 'unavailable',
      patch: null,
      reason: 'History was rewritten, and comparing across that needs `sinceBase`.',
    })
  })

  it('names the files a rebase renames instead of returning a partial patch', async () => {
    const [since, sinceBase] = [await repo.sha('pr'), await repo.sha('main')]
    await rebase('a\nB\nc\nd\ne\nf\n', 'moved.txt')
    expect(await getDiff(config(), { since, sinceBase })).toMatchObject({
      kind: 'unavailable',
      reason: 'The rewritten pull request renames files (moved.txt).',
    })
  })

  it('gives the git failure when the own change cannot be computed', async () => {
    const since = await repo.sha('pr')
    await rebase('a\nB\nc\nd\ne\nF\n')
    const found = await getDiff(config(), { since, sinceBase: OLD })
    expect(found.reason).toBe('The reviewed head or the head shares no ancestor with its base.')
  })
})

describe('getDiff from the API', () => {
  const api = (compare: object) => async (args: string[]) => {
    if (args[0] === 'pr') {
      return JSON.stringify({ baseRefName: 'main', baseRefOid: BASE, headRefOid: HEAD })
    }
    return args.includes('-H') ? `PATCH ${args[1]}` : JSON.stringify(compare)
  }

  it('pins the whole diff to the base and head it returns', async () => {
    const files = [{ filename: 'a.mts', additions: 2, deletions: 1 }]
    const found = await getDiff({ ...target, gh: api({ status: 'diverged', files }) })
    expect(found).toMatchObject({ kind: 'full', paths: ['a.mts'], lines: 3 })
    expect(found.patch).toBe(`PATCH repos/o/r/compare/${BASE}...${HEAD}`)
  })

  it('says the file list was cut', async () => {
    const files = Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}` }))
    const found = await getDiff({ ...target, gh: api({ status: 'ahead', files }) }, { since: OLD })
    expect(found).toMatchObject({ kind: 'ahead', truncated: true })
  })

  it('fails when the changed files cannot be listed', async () => {
    await expect(getDiff({ ...target, gh: api({}) })).rejects.toThrow('could not list')
  })

  it.each([
    ['diverged', 'History was rewritten, and comparing across that needs a checkout.'],
    [undefined, 'That commit could not be compared with the head.'],
  ])('has no patch since a commit whose compare is %s', async (status, reason) => {
    const found = await getDiff({ ...target, gh: api({ status }) }, { since: OLD })
    expect(found).toMatchObject({ kind: 'unavailable', patch: null, reason })
  })

  it.each([
    ['since', { since: '--output=x' }],
    ['sinceBase', { since: OLD, sinceBase: 'main' }],
  ])('refuses a %s that is not a full SHA', async (name, options) => {
    await expect(getDiff({ ...target, gh: api({}) }, options)).rejects.toThrow(
      `${name} must be a full lowercase commit SHA.`,
    )
  })
})
