import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { runGit } from '../../gh-cli/index.mts'
import { fixture } from './__tests__/linked-code-fixture.mts'
import { clearLinkedCode, stageClone } from './linked-code.mts'
import { ruleSummary, stageRuleSources } from './stage.mts'

it.each([
  ['package.json', '-  "@orchard/pear": "1.1.0"\n+  "@orchard/pear": "1.2.0"', 'v1.2.0', '.'],
  [
    'pnpm-lock.yaml',
    " importers:\n   .:\n     dependencies:\n       '@orchard/pear':\n+        version: 1.2.0",
    '@orchard/pear@1.2.0',
    'libs/pear',
  ],
  [
    'package-lock.json',
    '     "node_modules/@orchard/pear": {\n-      "version": "1.1.0",\n+      "version": "1.2.0",',
    '',
    'libs/pear',
  ],
])('stages the dependency bumped only in %s', async (file, patch, tag, manifest) => {
  const { related, origin, name, old, latest, tree, read, out, dir } = await fixture(manifest)
  if (tag) await runGit(['-C', origin, 'tag', tag, old])
  const result = await stageRuleSources(out, {
    related,
    changedPaths: [file],
    readHead: async (path) => {
      if (path !== (file === 'package.json' ? 'pnpm-lock.yaml' : file)) return undefined
      return path === 'pnpm-lock.yaml'
        ? 'importers: {".": {dependencies: {"@orchard/pear": {version: 1.2.0}}}}'
        : '{"packages":{"":{"dependencies":{"@orchard/pear":"1.2.0"}},"node_modules/@orchard/pear":{"version":"1.2.0"}}}'
    },
    diff: `diff --git a/${file} b/${file}\n${patch}`,
    missing: [],
  })
  expect(result.related).toEqual([name])
  if (!tag) expect(result.warnings).toEqual(['@orchard/pear: version not pinned (no-tag)'])
  expect(read('INDEX.md')).toContain(
    tag ? `tag ${tag} at ${old}` : `default branch origin/trunk at ${latest}`,
  )
  expect(read('INDEX.md')).toContain(tree)
  expect(read('INDEX.md')).not.toContain(dir)
  expect(read(join(tree, 'caller.ts'))).toBe(tag ? 'old' : 'new')
  expect(read(join('deps', name, 'AGENTS.md'))).toBe(tag ? 'old' : 'new')
})

it('keeps a tagged dependency separate from its default-branch consumer', async () => {
  const { stage, name, origin, old, latest, read, tree } = await fixture('modules/pear')
  await runGit(['-C', origin, 'tag', 'v1.2.0', old])
  const result = await stage(
    'diff --git a/package.json b/package.json\n+  "@orchard/pear": "^1.1.0"',
    'importers: {".": {dependencies: {"@orchard/pear": {version: 1.2.0}}}}',
  )
  expect(result.related).toEqual([name])
  expect(result.consumers).toEqual([name])
  expect(read(join(tree, 'caller.ts'))).toBe('old')
  expect(read(join('deps', name, 'AGENTS.md'))).toBe('old')
  expect(read(join('consumers', name, 'AGENTS.md'))).toBe('new')
  expect(read(join('linked', name, 'consumer-tree', 'caller.ts'))).toBe('new')
  const [deps, consumers] = read('INDEX.md').split('## Consumers')
  expect(deps).toContain('tag v1.2.0 at ' + old)
  expect(deps).toContain(tree + '/')
  expect(consumers).toContain('default branch origin/trunk at ' + latest)
  expect(consumers).toContain('linked/' + name + '/consumer-tree/')
})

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
  expect(index).toContain(JSON.stringify(tree + '/'))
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

it.each([
  ['matching', true, 'pear@1.5.0'],
  ['conflicting', false, undefined],
  ['shared', false, 'v1.5.0'],
  ['tree with matching packages', true, 'pear@1.5.0'],
  ['tree with conflicting packages', false, undefined],
] as const)('stages grouped releases with %s tags', async (kind, matching, expected) => {
  const { origin, old, latest, dir, out, name } = await fixture()
  const tags = ['pear@1.5.0', 'apple@1.5.0', 'v1.5.0']
  await runGit([
    '-C',
    origin,
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.org',
    'tag',
    '-am',
    'release',
    'pear@1.5.0',
    old,
  ])
  await runGit(['-C', origin, 'tag', 'apple@1.5.0', matching ? old : latest])
  if (kind.startsWith('tree')) await runGit(['-C', origin, 'tag', 'v1.5.0', old + '^{tree}'])
  if (kind === 'shared') await runGit(['-C', origin, 'tag', 'v1.5.0', old])
  const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, [], {
    name: 'pear, apple',
    tags,
  })
  expect(snapshot.refLabel).toBe(
    expected ? 'tag ' + expected + ' at ' + old : 'default branch origin/trunk at ' + latest,
  )
})
