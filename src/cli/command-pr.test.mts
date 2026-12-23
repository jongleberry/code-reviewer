import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { pullRepository } from '../pr/repo-fake-io.mts'
import { runReviewCommand } from './command.mts'
import type { ReviewDeps } from './deps.mts'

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

const runner = vi.fn((_owner: string, _repo?: string) => repo.gh)
const deps = {
  runner,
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
    expect(JSON.parse(printed)).toEqual({ kind: 'full', file: join(dir, 'diff.json'), patchFile })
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

  it('prints its help', async () => {
    expect(await run('--help')).toBe(0)
    expect(printed).toContain('code-reviewer pr classify-push PR')
  })

  it.each([
    [['diff'], 'see code-reviewer pr --help'],
    [['nope', 'o/r#7'], 'see code-reviewer pr --help'],
    [['diff', 'o/r#7', 'o/r#8'], 'see code-reviewer pr --help'],
    [['classify-push', 'o/r#7', '--tree', '/tree'], 'needs --since and --tree'],
    [['classify-push', 'o/r#7', '--since', 'a'.repeat(40)], 'needs --since and --tree'],
  ])('refuses %j', async (args, message) => {
    expect(await run(...args)).toBe(2)
    expect(failed).toContain(message)
  })
})
