import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { conversation, conversationGh, review } from '../pr/conversation-fake-io.mts'
import { reviewMarker } from '../pr/markers.mts'
import { pullRepository } from '../pr/repo-fake-io.mts'
import { runReviewCommand } from './command.mts'
import type { ReviewDeps } from './deps.mts'
import type { PrReview } from '../review/context-query.mts'

let repo: Awaited<ReturnType<typeof pullRepository>>
let out: string
let printed = ''
let failed = ''
beforeEach(async () => {
  repo = await pullRepository()
  out = mkdtempSync(join(tmpdir(), 'command-pr-'))
  printed = ''
  failed = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
    printed += String(text)
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation((text) => {
    failed += String(text)
    return true
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  repo.remove()
  rmSync(out, { recursive: true, force: true })
})

let reviews: PrReview[] = []
const runner = vi.fn(
  (_owner: string, _repo?: string) => (args: string[]) =>
    args[0] === 'pr' ? repo.gh(args) : conversationGh(conversation(reviews))(args),
)
const deps = {
  runner,
  createPrepareIo: () => ({ trusted: async () => new Set(['my-bot']) }),
  writeFile: (path: string, text: string) => writeFileSync(path, text),
} as unknown as ReviewDeps
const run = (...args: string[]) => runReviewCommand(['pr', ...args], deps)

describe('code-reviewer pr', () => {
  it('prints the diff as JSON, read with the login for that repository', async () => {
    expect(await run('diff', 'o/r#7', '--tree', repo.tree)).toBe(0)
    expect(JSON.parse(printed)).toMatchObject({ kind: 'full', paths: ['feature.txt'] })
    expect(runner).toHaveBeenLastCalledWith('o', 'r')
  })

  it('writes the diff and its patch to --out and prints the paths', async () => {
    const dir = join(out, 'new')
    await run('diff', '7', '--repo', 'o/r', '--tree', repo.tree, '--out', dir)
    const patchFile = join(dir, 'diff.patch')
    expect(JSON.parse(printed)).toEqual({
      schemaVersion: 1,
      kind: 'full',
      file: join(dir, 'diff.json'),
      patchFile,
    })
    const saved = JSON.parse(readFileSync(join(dir, 'diff.json'), 'utf8')) as object
    expect(saved).toMatchObject({ kind: 'full', patchFile })
    expect(saved).not.toHaveProperty('patch')
    expect(readFileSync(patchFile, 'utf8')).toContain('+B')
  })

  it('writes no patch file when there is no patch', async () => {
    const since = await repo.sha('pr')
    await repo.git('checkout', '-q', '-B', 'pr', 'main')
    await repo.commit('feature.txt', 'rewritten\n')
    await run('diff', 'o/r#7', '--tree', repo.tree, '--since', since, '--out', out)
    expect(JSON.parse(printed)).toMatchObject({ kind: 'unavailable', patchFile: null })
  })

  it('classifies the push', async () => {
    const since = await repo.sha('pr')
    expect(await run('classify-push', 'o/r#7', '--tree', repo.tree, '--since', since)).toBe(0)
    expect(JSON.parse(printed)).toMatchObject({ kind: 'unchanged' })
  })

  it('reads the last review of its own login, or of the one named', async () => {
    reviews = [review('R1'), review('R2', { author: { login: 'other-bot' } })]
    await run('last-review', 'o/r#7')
    expect(JSON.parse(printed)).toMatchObject({ review: { id: 'R1' } })
    printed = ''
    await run('last-review', 'o/r#7', '--login', 'other-bot')
    expect(JSON.parse(printed)).toMatchObject({ review: { id: 'R2' } })
  })

  it('compares with the commit and base of the last review, across a rebase', async () => {
    const marker = { sha: await repo.sha('pr'), baseSha: await repo.sha('main') }
    reviews = [review('R1', { body: reviewMarker('mine', marker) })]
    await repo.git('checkout', '-q', 'main')
    await repo.commit('other.txt', 'from main\n')
    await repo.git('checkout', '-q', '-B', 'pr', 'main')
    await repo.commit('feature.txt', 'a\nB\nc\nd\ne\nF\n')
    await run('diff', 'o/r#7', '--tree', repo.tree, '--since-review', '--marker', 'mine')
    expect(JSON.parse(printed)).toMatchObject({ kind: 'rewritten', since: marker.sha })
    printed = ''
    await run('classify-push', 'o/r#7', '--tree', repo.tree, '--since-review', '--marker', 'mine')
    expect(JSON.parse(printed)).toMatchObject({ kind: 'substantive', reviewedSha: marker.sha })
  })

  it('lets --since-base stand in for a base the last review did not record', async () => {
    const [sha, base] = [await repo.sha('pr'), await repo.sha('main')]
    reviews = [review('R1', { commit: { oid: sha } })]
    await repo.git('checkout', '-q', '-B', 'pr', 'main')
    await repo.commit('feature.txt', 'a\nB\nc\nd\ne\nF\n')
    const args = ['diff', 'o/r#7', '--tree', repo.tree, '--since-review']
    await run(...args)
    expect(JSON.parse(printed)).toMatchObject({ kind: 'unavailable' })
    printed = ''
    await run(...args, '--since-base', base)
    expect(JSON.parse(printed)).toMatchObject({ kind: 'rewritten' })
  })

  it('writes the context, with only what is new since the last review when asked', async () => {
    reviews = [
      review('R1', { author: { login: 'other-bot' } }),
      review('R2', { submittedAt: '2026-12-02T00:00:00Z' }),
    ]
    const read = async (...args: string[]) => {
      printed = ''
      expect(await run('context', 'o/r#7', ...args)).toBe(0)
      return JSON.parse(printed) as { reviews: unknown[] }
    }
    expect((await read()).reviews).toHaveLength(2)
    expect(await read('--since-review')).toMatchObject({ schemaVersion: 1, reviews: [] })
    expect((await read('--since-time', '2026-11-30T00:00:00Z')).reviews).toHaveLength(1)
    const file = join(out, 'context.json')
    expect(await read('--out', out)).toEqual({ schemaVersion: 1, file })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ schemaVersion: 1, pr: 7 })
  })

  it('does not pass a full diff off as one since a review that does not exist', async () => {
    reviews = []
    expect(await run('diff', 'o/r#7', '--since-review')).toBe(2)
    expect(failed).toContain('no earlier review was found')
  })

  it('hands a write to the write commands, with the login to post as', async () => {
    const trusted = vi.fn(async () => new Set(['my-bot']))
    const posting = {
      ...deps,
      createPrepareIo: () => ({ trusted }),
      readFile: () => JSON.stringify({ sha: 'a'.repeat(40), body: '' }),
    } as unknown as ReviewDeps
    const args = ['pr', 'post', 'o/r#7', '--marker', 'final-review', '--review', 'r.json']
    expect(await runReviewCommand(args, posting)).toBe(2)
    expect(trusted).toHaveBeenCalledOnce()
    expect(failed).toContain('choose another')
  })

  it('prints what a write did', async () => {
    const answers: ReturnType<typeof conversationGh> = async () => ''
    const resolving = { ...deps, runner: () => answers } as unknown as ReviewDeps
    expect(await runReviewCommand(['pr', 'resolve', 'o/r#7', '--thread', 'T1'], resolving)).toBe(0)
    expect(JSON.parse(printed)).toEqual({ schemaVersion: 1, resolved: ['T1'] })
  })

  it('prints its help', async () => {
    expect(await run('--help')).toBe(0)
    expect(printed).toContain('code-reviewer pr classify-push PR')
  })

  it.each([
    [['diff'], 'see code-reviewer pr --help'],
    [['classify-push', 'o/r#7', '--out', 'd'], 'does not take --out'],
    [['resolve', 'o/r#7', '--dry-run'], 'does not take --dry-run'],
    [['diff', 'o/r#7', '--since-base', 'a'.repeat(40)], '--since-base needs'],
    [['diff', 'o/r#7', '--marker', 'mine'], '--marker needs --since-review'],
    [['nope', 'o/r#7'], 'see code-reviewer pr --help'],
    [['diff', 'o/r#7', 'o/r#8'], 'see code-reviewer pr --help'],
    [['classify-push', 'o/r#7', '--tree', '/tree'], 'needs --tree, and --since'],
    [['classify-push', 'o/r#7', '--since', 'a'.repeat(40)], 'needs --tree, and --since'],
    [['context', 'o/r#7', '--since-review', '--since-time', 'x'], 'not both'],
    [['diff', 'o/r#7', '--since', 'a'.repeat(40), '--since-review'], 'not both'],
  ])('refuses %j', async (args, message) => {
    expect(await run(...args)).toBe(2)
    expect(failed).toContain(message)
  })
})
