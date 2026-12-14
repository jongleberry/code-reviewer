import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { runGit } from '../../gh-cli/index.mts'
import { fixture } from './__tests__/linked-code-fixture.mts'
import { stageClone } from './linked-code.mts'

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

it.each([
  ['head', 'pear, apple: version not pinned (lookup-failed)'],
  ['base', 'pear, apple: release diff skipped (release-diff-failed)'],
] as const)(
  'reports a grouped %s fetch failure even when package tags agree',
  async (side, warning) => {
    const { dir, out, name, old, latest } = await fixture()
    const missing = 'f'.repeat(40)
    snapshotGit.mockResolvedValueOnce(
      [
        'ref: refs/heads/trunk\tHEAD',
        (side === 'head' ? missing : latest) + '\trefs/tags/v2.0.0',
        latest + '\trefs/tags/pear@2.0.0',
        latest + '\trefs/tags/apple@2.0.0',
        missing + '\trefs/tags/v1.0.0',
        old + '\trefs/tags/pear@1.0.0',
        old + '\trefs/tags/apple@1.0.0',
      ].join('\n'),
    )
    const warnings: string[] = []
    const snapshot = await stageClone(out, name, { dir, ref: 'origin/trunk' }, warnings, {
      name: 'pear, apple',
      tags: ['pear@2.0.0', 'apple@2.0.0', 'v2.0.0'],
      baseTags: ['pear@1.0.0', 'apple@1.0.0', 'v1.0.0'],
    })
    expect(warnings.filter((message) => message.startsWith('pear, apple:'))).toEqual([warning])
    if (side === 'base') expect(snapshot.refLabel).toBe('tag v2.0.0 at ' + latest)
  },
)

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
