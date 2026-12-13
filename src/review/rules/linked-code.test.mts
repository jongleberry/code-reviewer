import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { runGit } from '../../gh-cli/index.mts'
import { parseRepoConfig } from './config.mts'
import { clearLinkedCode, stageClone } from './linked-code.mts'
import { cloneCandidates } from './sources.mts'
import { ruleSummary, stageRuleSources } from './stage.mts'

const snapshotGit = vi.hoisted(() => vi.fn<(args: string[]) => Promise<string>>())
const extract = vi.hoisted(() => vi.fn<(args: string[]) => Promise<string>>())
vi.mock('../../gh-cli/index.mts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../gh-cli/index.mts')>()
  return {
    ...original,
    createCommandRunner: (...args: Parameters<typeof original.createCommandRunner>) => {
      const run = original.createCommandRunner(...args)
      return args[0] === 'tar'
        ? extract.mockImplementation(run)
        : snapshotGit.mockImplementation(run)
    },
  }
})

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function fixture(manifest?: string) {
  const root = mkdtempSync(join(tmpdir(), 'linked repo-'))
  dirs.push(root)
  const origin = join(root, 'acme', 'lib')
  const clones = join(root, 'clones')
  const name = "lib's café"
  const dir = join(clones, name)
  const out = join(root, 'run')
  const git = (...args: string[]) => runGit(['-C', origin, ...args])
  const commit = async (value: string) => {
    writeFileSync(join(origin, 'caller.ts'), value)
    writeFileSync(join(origin, 'AGENTS.md'), value)
    await git('add', '.')
    await git('-c', 'user.name=test', '-c', 'user.email=test@example.org', 'commit', '-qm', value)
    return (await git('rev-parse', 'HEAD')).trim()
  }
  await runGit(['init', '-q', '-b', 'trunk', origin])
  if (manifest) {
    mkdirSync(join(origin, manifest), { recursive: true })
    writeFileSync(join(origin, manifest, 'package.json'), '{"name":"@orchard/pear"}')
  }
  const old = await commit('old')
  await runGit(['clone', '-q', origin, dir])
  if (!manifest) await runGit(['clone', '-q', origin, join(clones, 'unused')])
  await runGit(['-C', dir, 'switch', '-qc', 'topic'])
  writeFileSync(join(dir, 'caller.ts'), 'uncommitted')
  symlinkSync(dir, join(origin, 'external'))
  symlinkSync('.', join(origin, 'root-alias'))
  for (const path of [
    'build',
    'fixtures',
    'packages/pkg/dist',
    'packages/pkg/vendor',
    'packages/pkg/test-cases',
  ]) {
    mkdirSync(join(origin, path), { recursive: true })
    writeFileSync(join(origin, path, 'ignored.ts'), 'ignored')
  }
  writeFileSync(join(origin, 'packages/pkg/app.wasm'), 'binary')
  writeFileSync(join(origin, 'packages/pkg/app.ts'), 'source')
  mkdirSync(join(origin, 'crates/lib/src/edge_index/build'), { recursive: true })
  writeFileSync(join(origin, 'crates/lib/src/edge_index/build/mod.rs'), 'implementation')
  const latest = await commit('new')
  const related = await cloneCandidates(clones, runGit, 'acme/app')
  const consumes = (repo: string) =>
    parseRepoConfig(JSON.stringify({ consumes: [{ repo }] }), 'config.json')
  const configs = {
    byRepo: new Map([
      ['acme/app', consumes('acme/lib')],
      ['acme/lib', consumes('acme/app')],
    ]),
    byOwner: new Map(),
    problems: [],
  }
  const stage = (diff = '', lock?: string, base?: string) =>
    stageRuleSources(out, {
      related,
      repoId: 'acme/app',
      configs,
      readBase: async (path) => (path === 'pnpm-lock.yaml' ? base : undefined),
      readHead: async (path) => (path === 'pnpm-lock.yaml' ? lock : undefined),
      diff,
      changedPaths: ['a'],
      missing: [],
    })
  const read = (file: string) => readFileSync(join(out, 'rules', file), 'utf8')
  return {
    related,
    stage,
    read,
    origin,
    dir,
    out,
    name,
    latest,
    old,
    tree: join('linked', name, 'tree'),
  }
}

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

it('cleans a failed export and still offers the pinned rules', async () => {
  const { dir, out, name } = await fixture()
  const warnings: string[] = []
  const dest = join(out, 'rules', 'linked', name)
  mkdirSync(dest, { recursive: true })
  mkdirSync(join(dest, 'snapshot.tar'))
  const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, warnings)
  expect(snapshot.codeHint).toBe('unavailable')
  expect(warnings[0]).toMatch(/could not export .*git archive exited with code \d+/u)
  expect(await snapshot.reader.read('AGENTS.md')).toBe('new')
  expect(existsSync(join(dest, 'tree'))).toBe(false)
})

it.each([
  [Object.assign(new Error(), { killed: true }), 'tar timed out after 30000 ms'],
  [Object.assign(new Error(), { code: 'ENOENT' }), 'tar failed (ENOENT)'],
  [new Error('unexpected'), 'tar failed: Error: unexpected'],
  ['unknown', 'tar failed: unknown'],
] as const)('reports extraction failures through stageClone: %s', async (error, message) => {
  const { dir, out, name } = await fixture()
  const warnings: string[] = []
  extract.mockRejectedValueOnce(error)
  const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, warnings)
  expect(snapshot.codeHint).toBe('unavailable')
  expect(warnings[0]).toContain(message)
})

it('keeps untrusted manifest and lockfile values out of warnings and the rules index', async () => {
  const { stage, read, tree } = await fixture('.')
  const diff =
    'diff --git a/package.json b/package.json\n+  "@orchard/pear": "^1.3.0 untrusted-manifest"'
  for (const lock of [
    undefined,
    'importers: {".": {dependencies: {"@orchard/pear": {version: "1.3.0 untrusted-lock"}}}}',
  ]) {
    const result = await stage(diff, lock)
    expect(result.warnings).toEqual([
      expect.stringMatching(/^@orchard\/pear: version not pinned \([a-z-]+\)$/u),
    ])
    expect(read('INDEX.md')).not.toContain('untrusted')
    expect(read('INDEX.md')).toContain('version not pinned')
    expect(read(join(tree, 'caller.ts'))).toBe('new')
  }
})

it.each([
  ['found', undefined],
  ['missing', 'no-tag'],
  ['lookup failed', 'lookup-failed'],
  ['fetch failed', 'lookup-failed'],
] as const)('reports the release tag outcome when %s', async (scenario, reason) => {
  const { dir, origin, old, latest, out, name } = await fixture()
  if (scenario === 'found') await runGit(['-C', origin, 'tag', 'v1.2.0', old])
  if (scenario === 'lookup failed') await runGit(['-C', dir, 'remote', 'remove', 'origin'])
  if (scenario === 'fetch failed')
    snapshotGit.mockResolvedValueOnce('f'.repeat(40) + '\trefs/tags/v1.2.0\n')
  const warnings: string[] = []
  const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, warnings, {
    name: 'pear',
    tags: ['v1.2.0'],
  })
  expect(warnings.filter((message) => message.startsWith('pear:'))).toEqual(
    reason ? ['pear: version not pinned (' + reason + ')'] : [],
  )
  if (scenario === 'found') expect(snapshot.refLabel).toBe('tag v1.2.0 at ' + old)
  if (scenario === 'missing')
    expect(snapshot.refLabel).toBe('default branch origin/trunk at ' + latest)
})

const bump =
  'diff --git a/package.json b/package.json\n-  "@orchard/pear": "1.0.0"\n+  "@orchard/pear": "2.0.0"'
const lockFor = (version: string) =>
  JSON.stringify({ importers: { '.': { dependencies: { '@orchard/pear': { version } } } } })

it.each([
  'full',
  'oversized',
  'missing tag',
  'unpinned',
  'unchanged',
  'invalid tag',
  'fetch failure',
])('stages a release comparison: %s', async (scenario) => {
  const { stage, read, name, out, origin, old, tree } = await fixture('.')
  const release = join('linked', name, 'release')
  if (scenario === 'oversized') {
    writeFileSync(join(origin, 'large.txt'), 'x'.repeat(1024 * 1024))
    await runGit(['-C', origin, 'add', 'large.txt'])
    await runGit([
      '-C',
      origin,
      '-c',
      'user.name=test',
      '-c',
      'user.email=test@example.org',
      'commit',
      '-qm',
      'large',
    ])
  }
  await runGit(['-C', origin, 'tag', '@orchard/pear@2.0.0'])
  if (scenario !== 'missing tag')
    await runGit([
      '-C',
      origin,
      'tag',
      'v1.0.0',
      scenario === 'invalid tag' ? old + ':caller.ts' : old,
    ])
  if (scenario === 'fetch failure')
    snapshotGit.mockResolvedValueOnce(
      'f'.repeat(40) +
        '\trefs/tags/v1.0.0\n' +
        (await runGit(['-C', origin, 'rev-parse', 'HEAD'])).trim() +
        '\trefs/tags/@orchard/pear@2.0.0\n',
    )
  const base = scenario === 'unpinned' ? '^1.0.0' : scenario === 'unchanged' ? '2.0.0' : '1.0.0'
  await stage(bump, lockFor('2.0.0'), lockFor(base))
  const index = read('INDEX.md')
  expect(index).toContain('tag @orchard/pear@2.0.0')
  expect(read(join(tree, 'caller.ts'))).toBe('new')
  expect(index).not.toMatch(/caller.ts|implementation|diff --git/u)
  if (scenario === 'full' || scenario === 'oversized') {
    expect(index).toContain('untrusted')
    expect(index).toContain(release + '/stat.txt')
    expect(read(release + '/stat.txt')).toContain('caller.ts')
    if (scenario === 'full') {
      expect(index).toContain(release + '/patch/INDEX.md')
      const page = read(release + '/patch/INDEX.md')
        .split('\n')
        .find((line) => line.endsWith(' caller.ts'))
        ?.split('`')[1]
      expect(page).toMatch(/\/patch\/\d+\.patch$/u)
      expect(readFileSync(page!, 'utf8')).toMatch(/-old[\s\S]*\+new/u)
    } else {
      expect(index).toContain('stat only')
      expect(existsSync(join(out, 'rules', release, 'patch'))).toBe(false)
    }
  } else {
    expect(existsSync(join(out, 'rules', release))).toBe(false)
    expect(index).toContain(
      {
        'missing tag': 'no-base-tag',
        unpinned: 'no-direct-version',
        unchanged: 'unchanged',
        'invalid tag': 'release-diff-failed',
        'fetch failure': 'release-diff-failed',
      }[scenario],
    )
  }
})
