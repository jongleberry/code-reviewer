import { describe, expect, it } from 'vitest'
import { setup } from './__tests__/changelog-fixture.mts'
import { envDocument, platformNames, projectDocument } from './__tests__/lockfile-fixture.mts'
import { bumps } from './bumps.mts'
import { input } from './stage-fixture.mts'
import { stageRuleSources } from './stage.mts'

const lockfile = (path: string, base: string, head: string) =>
  input({
    changedPaths: [path],
    readBase: async (file) => (file === path ? base : undefined),
    readHead: async (file) => (file === path ? head : undefined),
  })

const pairs = async (base: string, head: string, notes: string[] = []) =>
  (await bumps(lockfile('pnpm-lock.yaml', base, head), notes)).map(
    (item) => `${item.name} ${item.old} → ${item.next}`,
  )

describe('a two-document pnpm lockfile', () => {
  it('yields the changes of both documents', async () => {
    const notes: string[] = []
    expect(
      await pairs(
        envDocument('12.0.0') + projectDocument({ pear: '1.0.0' }),
        envDocument('12.1.0') + projectDocument({ pear: '1.2.0' }),
        notes,
      ),
    ).toEqual(['pear 1.0.0 → 1.2.0', 'pnpm 12.0.0 → 12.1.0'])
    expect(notes).toEqual([])
  })

  it('does not let one document hide an upgrade in the other', async () => {
    expect(
      await pairs(
        envDocument('12.0.0') + projectDocument({ pnpm: '12.0.0' }),
        envDocument('12.0.0') + projectDocument({ pnpm: '12.1.0' }),
      ),
    ).toEqual(['pnpm 12.0.0 → 12.1.0'])
  })

  it('reads the project when the environment document is new', async () => {
    expect(
      await pairs(
        projectDocument({ pear: '1.0.0' }),
        envDocument('12.1.0') + projectDocument({ pear: '1.2.0' }),
      ),
    ).toEqual(['pear 1.0.0 → 1.2.0'])
  })

  it('pairs an upgrade beside an unchanged version whose peers moved', async () => {
    const lock = (version: string, peer: string) =>
      JSON.stringify({
        packages: { ['pear@' + version]: {}, 'pear@2.0.0': {} },
        snapshots: { local: {}, ['pear@' + version]: {}, [`pear@2.0.0(react@${peer})`]: {} },
      })
    const notes: string[] = []
    expect(await pairs(lock('1.0.0', '18.0.0'), lock('1.1.0', '19.0.0'), notes)).toEqual([
      'pear 1.0.0 → 1.1.0',
    ])
    expect(notes).toEqual([])
  })

  it('keeps a package.json upgrade the environment document also has', async () => {
    const files = (version: string, lock: string) => async (path: string) =>
      path === 'pnpm-lock.yaml'
        ? envDocument(lock) + projectDocument({ pear: '1.0.0' })
        : path === 'package.json'
          ? `{"devDependencies":{"pnpm":"${version}"}}`
          : undefined
    const items = await bumps(
      input({
        changedPaths: ['package.json', 'pnpm-lock.yaml'],
        readBase: files('11.0.0', '12.0.0'),
        readHead: files('11.1.0', '12.1.0'),
      }),
      [],
    )
    expect(items.map((item) => item.next)).toEqual(['12.1.0', '11.1.0'])
  })

  it.each([
    ['two project documents', projectDocument({ pear: '1.0.0' }).repeat(2)],
    ['an alias in a later document', envDocument('12.0.0') + '---\na: &a [1]\nb: *a\n'],
  ])('notes %s as unreadable', async (_name, text) => {
    const notes: string[] = []
    expect(await pairs(text, text, notes)).toEqual([])
    expect(notes).toEqual(['Changelogs: could not read versions in "pnpm-lock.yaml"'])
  })
})

describe('platform builds', () => {
  const tool = (version: string, over: Record<string, unknown> = {}) => ({
    version,
    builds: ['@tool/linux-x64'],
    ...over,
  })
  const lock = (parent: ReturnType<typeof tool>, buildVersion = parent.version) =>
    JSON.stringify({
      packages: {
        'node_modules/tool': {
          version: parent.version,
          optionalDependencies: Object.fromEntries(
            parent.builds.map((name) => [name, buildVersion]),
          ),
        },
        'node_modules/@tool/linux-x64': { version: buildVersion, os: ['linux'] },
      },
    })
  const names = async (base: string, head: string) =>
    (await bumps(lockfile('package-lock.json', base, head), [])).map((item) => item.name)

  it('folds a build listed by its package in an npm lockfile', async () => {
    expect(await names(lock(tool('1.0.0')), lock(tool('1.1.0')))).toEqual(['tool'])
  })

  it('keeps a build whose package does not list it', async () => {
    const unlisted = { builds: [] }
    expect(await names(lock(tool('1.0.0', unlisted)), lock(tool('1.1.0', unlisted)))).toEqual([
      'tool',
      '@tool/linux-x64',
    ])
  })

  it('keeps a build versioned apart from its package', async () => {
    expect(await names(lock(tool('1.0.0'), '2.0.0'), lock(tool('1.1.0'), '2.1.0'))).toEqual([
      'tool',
      '@tool/linux-x64',
    ])
  })

  it('looks up the package and an unrelated dependency past more than 30 builds', async () => {
    const builds = platformNames('@fruit/binding', 32)
    const { out, read, urls } = setup(
      '{"repository":"github:fruit/tools"}',
      '{"repository":"github:veg/leek"}',
      '[{"tag_name":"tools_v0.0.0","body":"skip"},{"tag_name":"tools@1.1.0","body":"tool notes"}]',
      '[{"tag_name":"v2.1.0","body":"leek notes"}]',
    )
    const project = (tools: string, leek: string) =>
      projectDocument({ tools, leek }, { name: 'tools', builds })
    await stageRuleSources(
      out,
      lockfile('pnpm-lock.yaml', project('1.0.0', '2.0.0'), project('1.1.0', '2.1.0')),
    )
    expect(urls.filter((url) => url.startsWith('https://registry.npmjs.org/'))).toEqual([
      'https://registry.npmjs.org/tools/latest',
      'https://registry.npmjs.org/leek/latest',
    ])
    expect(read('changelogs/1.md')).toContain('tool notes')
    expect(read('changelogs/2.md')).toContain('leek notes')
    expect(read()).not.toContain('limit reached')
  })
})
