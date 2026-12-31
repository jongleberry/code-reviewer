import { expect, it } from 'vitest'
import { source, setup, bump } from './__tests__/changelog-fixture.mts'
import { cutChangelog, inRange } from './changelogs.mts'
import { groupBumps } from './changelog-groups.mts'
import { input } from './stage-fixture.mts'
import { stageRuleSources } from './stage.mts'

const monorepo = (names: string[]) =>
  '{"dependencies":{' + names.map((name) => `"${name}":"^VERSION"`).join(',') + '}}'
const monorepoMetadata = '{"repository":"github:fruit/tools"}'

it.each([
  ['tag prefixed with the first package', 'a@1.10.0', true],
  ['tag prefixed with a later package', '@fruit/b@1.3.0', true],
  ['tag prefixed with another package', 'other@1.10.0', false],
  ['tag without a prefix', 'v1.10.0', true],
])('matches %s across a package group', (_name, tag, expected) => {
  const ranges = [
    { ...bump, name: 'a', old: '1.2.0', next: '1.10.0' },
    { ...bump, name: '@fruit/b', old: '1.0.0', next: '1.3.0' },
  ]
  expect(inRange(tag, ranges)).toBe(expected)
})

it('keeps each package to its own range within a group', () => {
  const ranges = [
    { ...bump, name: 'a', old: '1.2.0', next: '1.4.0' },
    { ...bump, name: 'b', old: '2.0.0', next: '2.1.0' },
  ]
  expect(inRange('a@1.10.0', ranges)).toBe(false)
  expect(inRange('b@2.1.0', ranges)).toBe(true)
})

it.each([
  ['oxlint_v1.99.0', true],
  ['oxfmt_v0.84.0', true],
  ['oxfmt_v1.99.0', false],
  ['oxlint_v0.84.0', false],
  ['crates_v1.99.0', false],
  ['oxlint-tsgolint_v1.99.0', false],
])('matches the underscore tag %s to the package it names', (tag, expected) => {
  const ranges = [
    { ...bump, name: 'oxlint', old: '1.96.0', next: '1.99.0' },
    { ...bump, name: 'oxfmt', old: '0.81.0', next: '0.84.0' },
  ]
  expect(inRange(tag, ranges)).toBe(expected)
})

it('cuts changelog headings by the package an underscore tag names', () => {
  const text = [
    '## oxlint_v1.10.0',
    'kept',
    '## crates_v1.10.0',
    'skip',
    '## @fruit/pear_v1.3.0',
    'also',
  ].join('\n')
  expect(cutChangelog(text, [{ ...bump, name: 'oxlint' }, bump])).toBe(
    '## oxlint_v1.10.0\nkept\n## @fruit/pear_v1.3.0\nalso',
  )
})

it('stages one file with the release notes of both oxc packages', async () => {
  const oxc = '{"repository":{"url":"git+https://github.com/oxc-project/oxc"}}'
  const { out, read, urls } = setup(
    oxc,
    oxc,
    JSON.stringify([
      { tag_name: 'oxlint_v1.10.0', body: 'lint notes' },
      { tag_name: 'oxfmt_v1.10.0', body: 'fmt notes' },
      { tag_name: 'crates_v1.10.0', body: 'crate notes' },
    ]),
  )
  const result = await stageRuleSources(out, source('package.json', monorepo(['oxlint', 'oxfmt'])))
  expect(result.written.filter((path) => path.includes('changelogs/'))).toHaveLength(1)
  expect(urls).toHaveLength(3)
  expect(read('changelogs/1.md')).toContain('lint notes')
  expect(read('changelogs/1.md')).toContain('fmt notes')
  expect(read('changelogs/1.md')).not.toContain('crate notes')
})

it('reads one repository once and counts its packages once against the limit', async () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  const { out, read, urls } = setup(
    ...names.map(() => monorepoMetadata),
    JSON.stringify([
      { tag_name: 'a@1.10.0', body: 'a fixed' },
      { tag_name: 'g@1.10.0', body: 'g fixed' },
      { tag_name: 'z@1.10.0', body: 'z unrelated' },
    ]),
  )
  const result = await stageRuleSources(out, source('package.json', monorepo(names)))
  expect(urls.filter((url) => url.includes('/releases'))).toEqual([
    'https://api.github.com/repos/fruit/tools/releases?per_page=100&page=1',
  ])
  expect(result.written.filter((path) => path.includes('changelogs/'))).toHaveLength(1)
  expect(read()).not.toContain('dependency limit')
  expect(read()).toContain('a 1.2.0 → 1.10.0 / b 1.2.0 → 1.10.0')
  expect(read()).toContain('(fruit/tools)')
  expect(read('changelogs/1.md')).toContain('a fixed')
  expect(read('changelogs/1.md')).toContain('g fixed')
  expect(read('changelogs/1.md')).not.toContain('unrelated')
})

it('groups repositories that differ only in case', async () => {
  const { out, urls } = setup(
    '{"repository":"github:Fruit/Tools"}',
    '{"repository":"github:fruit/tools"}',
    '[]',
    404,
    404,
  )
  await stageRuleSources(out, source('package.json', monorepo(['a', 'b'])))
  expect(urls.filter((url) => url.includes('/releases'))).toHaveLength(1)
})

it('reports packages without a repository and keeps the rest', async () => {
  const { out, read } = setup('{}', monorepoMetadata, '[{"tag_name":"b@1.10.0","body":"ok"}]')
  await stageRuleSources(out, source('package.json', monorepo(['a', 'b'])))
  expect(read()).toContain('a 1.2.0 → 1.10.0: missing GitHub repository')
  expect(read('changelogs/1.md')).toContain('ok')
})

it('stops looking up packages after the lookup bound', async () => {
  const names = Array.from({ length: 32 }, (_, i) => 'p' + i)
  const { out, read, urls } = setup(...names.map(() => monorepoMetadata))
  await stageRuleSources(out, source('package.json', monorepo(names)))
  expect(urls.filter((url) => url.startsWith('https://registry.npmjs.org/'))).toHaveLength(30)
  expect(read()).toContain('npm lookup limit reached (30 packages)')
  expect(read()).not.toContain('repository limit')
})

it('reports a registry quota failure for one package and keeps the rest', async () => {
  const { out, read } = setup(429, monorepoMetadata, '[{"tag_name":"b@1.10.0","body":"ok"}]')
  await stageRuleSources(out, source('package.json', monorepo(['a', 'b'])))
  expect(read()).toContain('a 1.2.0 → 1.10.0: npm quota exhausted')
  expect(read('changelogs/1.md')).toContain('ok')
})

it('reads the file fallback for packages without a matching release', async () => {
  const { out, read } = setup(
    monorepoMetadata,
    monorepoMetadata,
    '[{"tag_name":"a@1.10.0","body":"a release"}]',
    '## b@1.10.0\nb file notes',
  )
  await stageRuleSources(out, source('package.json', monorepo(['a', 'b'])))
  expect(read('changelogs/1.md')).toContain('a release')
  expect(read('changelogs/1.md')).toContain('b file notes')
})

it('says which packages have no notes when a release covers only some', async () => {
  const { out, read } = setup(
    monorepoMetadata,
    monorepoMetadata,
    '[{"tag_name":"a@1.10.0","body":"a release"}]',
    404,
    404,
  )
  await stageRuleSources(out, source('package.json', monorepo(['a', 'b'])))
  expect(read('changelogs/1.md')).toContain('a release')
  expect(read()).toContain('b: CHANGELOG.md missing')
})

it('does not count action bumps against the npm lookup bound', async () => {
  const bumps = Array.from({ length: 35 }, (_, i) => ({
    ...bump,
    name: 'fruit/pear' + i,
    action: true,
  }))
  const missing: string[] = []
  const result = await groupBumps(bumps, input(), 'https://api.github.com', missing)
  expect(result.exceeded).toBe(false)
  expect(result.groups).toHaveLength(35)
})
