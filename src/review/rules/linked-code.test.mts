import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { expect, it } from 'vitest'
import { runGit } from '../../gh-cli/index.mts'
import { fixture } from './__tests__/linked-code-fixture.mts'
import { clearLinkedCode, stageClone } from './linked-code.mts'
import { ruleSummary, stageRuleSources } from './stage.mts'

it('pins a selected dependency and consumer to the fetched default ref without touching the working tree', async () => {
  const { stage, read, dir, out, name, latest, old, tree } = await fixture()
  await runGit(['-C', dir, 'tag', 'local-only'])
  await runGit(['-C', dir, 'config', 'fetch.prune', 'true'])
  await runGit(['-C', dir, 'config', 'fetch.pruneTags', 'true'])
  await runGit([
    '-C',
    dir,
    'config',
    '--add',
    'remote.origin.fetch',
    '+refs/heads/trunk:refs/heads/other',
  ])
  const staged = await stage()
  expect((await runGit(['-C', dir, 'branch', '--list', 'other'])).trim()).toBe('')
  expect((await runGit(['-C', dir, 'tag', '--list', 'local-only'])).trim()).toBe('local-only')
  expect(staged.related).toEqual([name])
  expect(staged.consumers).toEqual([name])
  expect(staged.warnings).toBeUndefined()
  expect(read(join(tree, 'caller.ts'))).toBe('new')
  expect(read(join('deps', name, 'AGENTS.md'))).toBe('new')
  expect(read(join('consumers', name, 'AGENTS.md'))).toBe('new')
  expect(readFileSync(join(dir, 'caller.ts'), 'utf8')).toBe('uncommitted')
  expect(
    (await runGit(['-C', join(dir, '..', 'unused'), 'rev-parse', 'origin/trunk'])).trim(),
  ).toBe(old)
  const index = read('INDEX.md')
  expect(index).toContain('origin/trunk at ' + latest)
  // Both the dependency and the consumer entry name a path that opens from any folder.
  const locations = [...index.matchAll(/^Code: (.+)$/gmu)].map(([, hint]) => JSON.parse(hint!))
  expect(locations).toEqual(Array(2).fill(join(out, 'rules', tree) + '/'))
  for (const location of locations) {
    expect(isAbsolute(location)).toBe(true)
    expect(readFileSync(join(location, 'caller.ts'), 'utf8')).toBe('new')
  }
  expect(index).not.toContain(dir)
  expect(index).not.toContain('git -C')
  expect(existsSync(join(out, 'rules', tree, 'external'))).toBe(false)
  expect(existsSync(join(out, 'rules', tree, '.git'))).toBe(false)
  await stageRuleSources(out, { related: [], changedPaths: [], diff: '', missing: [] })
  expect(existsSync(join(out, 'rules', 'linked'))).toBe(false)
})

it('keeps nested source and skips bulky paths and directory aliases', async () => {
  const { stage, read, out, tree } = await fixture()
  await stage()
  expect(read(join(tree, 'crates/lib/src/edge_index/build/mod.rs'))).toBe('implementation')
  expect(read(join(tree, 'packages/pkg/app.ts'))).toBe('source')
  for (const path of [
    'build/ignored.ts',
    'fixtures/ignored.ts',
    'packages/pkg/dist/ignored.ts',
    'packages/pkg/vendor/ignored.ts',
    'packages/pkg/test-cases/ignored.ts',
    'packages/pkg/app.wasm',
    'root-alias',
  ])
    expect(existsSync(join(out, 'rules', tree, path)), path).toBe(false)
})

it('reports fallback to the local remote-tracking ref once and cleans up only the copy', async () => {
  const { stage, read, origin, old, tree, out, dir } = await fixture()
  rmSync(origin, { recursive: true })
  const result = ruleSummary(await stage())
  expect(result.warnings).toEqual([
    expect.stringContaining('fetch failed. Using local origin/trunk at ' + old),
  ])
  expect(read('INDEX.md')).toContain(result.warnings![0])
  expect(read(join(tree, 'caller.ts'))).toBe('old')
  clearLinkedCode(out)
  expect(existsSync(join(out, 'rules', 'linked'))).toBe(false)
  expect(readFileSync(join(dir, 'caller.ts'), 'utf8')).toBe('uncommitted')
})

it('keeps the local ref when remote discovery succeeds but fetch cannot update it', async () => {
  const { stage, dir, old, read, tree } = await fixture()
  writeFileSync(join(dir, '.git/refs/remotes/origin/trunk.lock'), '')
  const result = await stage()
  expect(result.warnings).toEqual([
    expect.stringContaining('fetch failed. Using local origin/trunk at ' + old),
  ])
  expect(read(join(tree, 'caller.ts'))).toBe('old')
})

it('does not substitute a topic HEAD when no default branch is known', async () => {
  const { dir, out, name, origin } = await fixture()
  clearLinkedCode(out)
  const warnings: string[] = []
  await runGit(['-C', origin, 'switch', '--detach'])
  const snapshot = await stageClone(out, name, { dir, ref: 'HEAD' }, warnings)
  expect(snapshot.codeHint).toBe('unavailable')
  expect(await snapshot.reader.read('AGENTS.md')).toBeUndefined()
  expect(warnings[0]).toContain('could not resolve')
})

it('lists an unresolved default ref only once under Missing', async () => {
  const { dir, stage, read, name } = await fixture()
  await runGit(['-C', dir, 'remote', 'remove', 'origin'])
  await stage()
  const missing = read('INDEX.md').split('## Missing')[1]
  expect(missing?.split('\n').filter((line) => line.startsWith(`- ${name}:`))).toEqual([
    `- ${name}: could not resolve the default branch after fetch. No linked code or rules available.`,
  ])
})
