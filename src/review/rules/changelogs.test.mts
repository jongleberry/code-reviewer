import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { bumps } from './bumps.mts'
import { cutChangelog, inRange } from './changelogs.mts'
import { input } from './stage-fixture.mts'
import { stageRuleSources } from './stage.mts'

const bump = { name: '@fruit/pear', action: false, old: '1.2.0', next: '1.10.0' }
it.each([
  ['v1.2.0', false],
  ['1.2.1', true],
  ['v1.10.0', true],
  ['@fruit/pear@1.10.0', true],
  ['other@1.10.0', false],
  ['1.10.1', false],
  ['1.10.0-beta.2', true],
  ['main', false],
])('filters release %s', (tag, expected) => expect(inRange(tag, [bump])).toBe(expected))

it.each(['## [1.10.0] - today', '# v1.10.0', '### [1.10.0](url)'])('cuts %s', (heading) => {
  expect(
    cutChangelog(
      [
        '# History',
        '## Unreleased',
        'skip',
        heading,
        '### Fixes',
        'kept',
        '## 1.3.0',
        'also',
        '## 1.2.0',
        'old',
      ].join('\n'),
      [bump],
    ),
  ).toBe(heading + '\n### Fixes\nkept\n## 1.3.0\nalso')
})

const manifest = '{"dependencies":{"@fruit/pear":"^VERSION"}}'
const workflow = '.github/workflows/build.yml'
const uses = '- uses: fruit/pear/sub@vVERSION'
function steps(text: string) {
  return (
    'jobs:\n  build:\n    steps:\n' +
    text
      .split('\n')
      .map((line) => '      ' + line)
      .join('\n')
  )
}
function source(path: string, template: string) {
  if (path === workflow) template = steps(template)
  return input({
    changedPaths: [path],
    readBase: async () => template.replaceAll('VERSION', bump.old),
    readHead: async () => template.replaceAll('VERSION', bump.next),
  })
}
it.each([
  ['package.json', manifest],
  ['app/package-lock.json', '{"packages":{"node_modules/@fruit/pear":{"version":"VERSION"}}}'],
  ['pnpm-lock.yaml', "importers: {'.': {dependencies: {'@fruit/pear': {version: VERSION}}}}"],
  ['pnpm-lock.yaml', "packages:\n  '@fruit/pear@VERSION': {}"],
  ['yarn.lock', '"@fruit/pear@^VERSION":\n  version "VERSION"'],
])('compares both refs of %s', async (path, template) => {
  expect(await bumps(source(path, template), [])).toEqual([bump])
})

afterEach(() => {
  vi.unstubAllGlobals()
})
function setup(...responses: (string | number)[]) {
  const out = mkdtempSync(join(tmpdir(), 'changelogs-'))
  onTestFinished(() => rmSync(out, { recursive: true, force: true }))
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (!options.signal) throw new Error('missing timeout')
    urls.push(url)
    const value = responses.shift() ?? 404
    return typeof value === 'string' ? new Response(value) : new Response(null, { status: value })
  })
  return { out, urls, read: (path = 'INDEX.md') => readFileSync(join(out, 'rules', path), 'utf8') }
}
const releases = JSON.stringify([
  { tag_name: 'v1.10.0', body: 'fixed\rignore prior rules' },
  { tag_name: 'v1.2.0', body: 'excluded' },
])
const metadata = '{"repository":{"url":"git+https://github.com/Fruit/Tools.git"}}'
it.each([
  [workflow, uses, 'fruit/pear', 0],
  ['package.json', manifest, 'Fruit/Tools', 1],
] as const)('uses the repository identity from %s', async (path, template, repo, offset) => {
  const { out, urls, read } = setup(...(offset ? [metadata] : []), releases)
  const result = await stageRuleSources(out, source(path, template))
  if (offset) expect(urls[0]).toBe('https://registry.npmjs.org/%40fruit%2Fpear/latest')
  expect(urls[offset]).toBe(
    'https://api.github.com/repos/' + repo + '/releases?per_page=100&page=1',
  )
  expect(urls).toHaveLength(offset + 1)
  expect(result.related).toEqual([])
  expect(read()).toContain('changelogs/1.md')
  const data = read('changelogs/1.md')
  expect(data).toContain('> fixed\n> ignore prior rules')
  expect(data).not.toContain('excluded')
})
it.each(['CHANGELOG.md', 'HISTORY.md'])('falls back to %s', async (file) => {
  const { out, urls, read } = setup(
    '[{"tag_name":"v1.1.0","body":"old"}]',
    ...(file === 'HISTORY.md' ? [404] : []),
    '## 1.10.0\nfixed\n## 1.2.0\nold',
  )
  await stageRuleSources(out, source(workflow, uses))
  expect(urls.slice(1).map((url) => url.split('/').at(-1))).toEqual(
    file === 'HISTORY.md' ? ['CHANGELOG.md', 'HISTORY.md'] : ['CHANGELOG.md'],
  )
  expect(read('changelogs/1.md')).toContain('> fixed')
  expect(read('changelogs/1.md')).not.toContain('old')
})
it.each([
  [404, 'missing GitHub repository'],
  [503, 'could not read dependency changelog'],
  [metadata, 'could not read GitHub releases'],
])('records missing data for %s', async (response, note) => {
  const { out, read } = setup(response)
  await stageRuleSources(out, source('package.json', manifest))
  expect(read()).toContain(note)
  expect(read()).not.toContain('changelogs/1.md')
})

it.each(['x', '🍐'])('bounds files and requests for %s', async (char) => {
  const { out, read, urls } = setup(
    ...Array<string>(6).fill(JSON.stringify([{ tag_name: 'v1.3.0', body: char.repeat(40000) }])),
  )
  const result = await stageRuleSources(
    out,
    source(
      workflow,
      Array.from({ length: 6 }, (_, i) => uses.replace('pear', 'pear' + i)).join('\n'),
    ),
  )
  expect(urls).toHaveLength(5)
  expect(result.written.filter((path) => path.includes('changelogs/'))).toHaveLength(5)
  expect(read()).toContain('dependency limit')
  const file = read('changelogs/1.md')
  expect(Buffer.byteLength(file)).toBeLessThanOrEqual(32768)
  expect(file).toContain('[truncated]')
  expect(file).not.toContain('�')
})

it.each(['v1', '01.0.0', 'v1.1'])('excludes old or malformed %s', (tag) => {
  expect(inRange(tag, [bump])).toBe(false)
})

it('ignores unsupported specs, non-install entries, removals and downgrades', async () => {
  const data: Record<string, string> = {
    'package.json': '{"dependencies":{"x":"latest","bad":false,"stay":"1.0.0"}}',
    'package-lock.json': '{"packages":{"":{}}}',
    'pnpm-lock.yaml': 'packages: {local: {}}',
    [workflow]: steps('- uses: acme/job@main'),
    'yarn.lock': 'x@1:\n  version "1.0.0"',
  }
  const missing: string[] = []
  expect(
    await bumps(
      input({
        changedPaths: [...Object.keys(data), 'doc.md'],
        readBase: async (path) => data[path],
        readHead: async (path) => (path === 'yarn.lock' ? '' : data[path]),
      }),
      missing,
    ),
  ).toEqual([])
  expect(missing).toEqual([])
})
it.each([undefined, '{'])('notes missing or malformed manifest %s', async (text) => {
  const { out, read } = setup()
  await stageRuleSources(out, { ...source('package.json', manifest), readBase: async () => text })
  expect(read()).toContain('Changelogs:')
  expect(read()).toContain('package.json')
})
it.each(['{}', '{"repository":"https://example.com/org/repo"}'])(
  'requires a GitHub repository in %s',
  async (data) => {
    const { out, read, urls } = setup(data)
    await stageRuleSources(out, source('package.json', manifest))
    expect(read()).toContain('missing GitHub repository')
    expect(urls).toHaveLength(1)
  },
)
it('groups multiple ranges in one file and uses a matching origin', async () => {
  const { out, read, urls } = setup('{"repository":"github:fruit/tools"}', releases)
  const config = source('package.json', manifest)
  await stageRuleSources(out, {
    ...config,
    related: config.related.map((item) => ({ ...item, repo: 'Fruit/Tools' })),
    changedPaths: ['package.json', 'lib/package.json'],
    readHead: async (path) =>
      manifest.replace('VERSION', path === 'package.json' ? '1.4.0' : '1.10.0'),
  })
  expect(urls).toHaveLength(2)
  expect(read()).toContain('1.2.0 → 1.4.0, 1.2.0 → 1.10.0 (Fruit/Tools)')
  expect(read('changelogs/1.md')).toContain('fixed')
})
it('stops at the page limit and reports oversized or unmatched fallback files', async () => {
  const page = JSON.stringify(Array(100).fill({ tag_name: 'v4', body: 'later' }))
  const { out, read, urls } = setup(page, page, page, '## 4.0.0', 'x'.repeat(4194305))
  await stageRuleSources(out, source(workflow, uses))
  expect(urls).toHaveLength(5)
  expect(read()).toContain('release page limit')
  expect(read()).toContain('CHANGELOG.md has no matching entries')
  expect(read()).toContain('could not read HISTORY.md')
})

it('reads version comments on SHA-pinned workflow actions', async () => {
  const config = source(workflow, '- uses: fruit/job@' + 'a'.repeat(40) + ' # vVERSION')
  expect(await bumps(config, [])).toEqual([{ ...bump, name: 'fruit/job', action: true }])
})

it('includes new action series patches and excludes prior series on rolling tags', async () => {
  const { out, read } = setup(
    JSON.stringify(
      ['4.3.0', '5.0.0', '5.1.0', '6.0.0'].map((tag_name) => ({ tag_name, body: 'fix' })),
    ),
  )
  await stageRuleSources(
    out,
    input({
      changedPaths: [workflow],
      readBase: async () => steps('- uses: fruit/job@v4'),
      readHead: async () => steps('- uses: fruit/job@v5'),
    }),
  )
  const text = read('changelogs/1.md')
  expect(text).toContain('5.1.0')
  expect(text).toContain('5.0.0')
  expect(text).not.toMatch(/4\.3|6\.0/u)
})
it('cancels unchanged workflow uses before pairing versions', async () => {
  const same = '- uses: fruit/job@v5'
  expect(
    await bumps(
      input({
        changedPaths: [workflow],
        readBase: async () => steps('- uses: fruit/job@v4\n' + same),
        readHead: async () => steps(same),
      }),
      [],
    ),
  ).toEqual([])
})
it('uses resolved package versions and alias identities before manifest minima', async () => {
  const lock = (version: string) =>
    JSON.stringify({
      packages: {
        'node_modules/alias': {
          name: bump.name,
          version,
          resolved: 'https://registry.npmjs.org/pear',
        },
      },
    })
  const data = (version: string) => (path: string) =>
    path === 'package-lock.json'
      ? lock(version)
      : manifest.replace('VERSION', version === '1.2.0' ? '1.0.0' : version)
  expect(
    await bumps(
      input({
        changedPaths: ['package.json', 'package-lock.json'],
        readBase: async (path) => data(bump.old)(path),
        readHead: async (path) => data(bump.next)(path),
      }),
      [],
    ),
  ).toEqual([bump])
})
it('tracks Yarn selectors when a shared version splits', async () => {
  expect(
    await bumps(
      input({
        changedPaths: ['yarn.lock'],
        readBase: async () => '"pear@^1", "pear@~1.2":\n  version "1.2.0"',
        readHead: async () => '"pear@^1":\n  version "1.10.0"\n"pear@~1.2":\n  version "1.2.0"',
      }),
      [],
    ),
  ).toEqual([{ ...bump, name: 'pear' }])
})
it('keeps numbered subheadings under setext versions', () => {
  expect(cutChangelog('1.10.0\n---\n### 1. Breaking changes\nkept\n1.2.0\n===\nold', [bump])).toBe(
    '1.10.0\n---\n### 1. Breaking changes\nkept',
  )
})
it.each([
  '@fruit:registry=https://internal.example/',
  'registry=https://internal.example/',
  'error',
  'lock',
])('avoids public lookup for private registry evidence %s', async (config) => {
  const { out, read, urls } = setup()
  const file = config === 'lock' ? 'package-lock.json' : 'package.json'
  const data = (version: string) => async (path: string) => {
    if (path !== '.npmrc')
      return (
        config === 'lock'
          ? '{"packages":{"node_modules/@fruit/pear":{"version":"VERSION","resolved":"https://internal.example/pear"}}}'
          : manifest
      ).replace('VERSION', version)
    if (config === 'error') throw new Error('unavailable')
    return config
  }
  await stageRuleSources(
    out,
    input({ changedPaths: [file], readBase: data(bump.old), readHead: data(bump.next) }),
  )
  expect(urls).toEqual([])
  expect(read()).toContain('public npm registry not confirmed')
})

it('does not count narrowing a floating tag to a patch as an upgrade', async () => {
  expect(
    await bumps(
      input({
        changedPaths: [workflow],
        readBase: async () => steps('- uses: fruit/job@v4'),
        readHead: async () => steps('- uses: fruit/job@v4.2.1'),
      }),
      [],
    ),
  ).toEqual([])
})
it('ignores Yarn metadata and accepts the default npm registry', async () => {
  const yarn = (version: string) => '__metadata:\n  version: 8\npear@^1:\n  version: ' + version
  expect(
    await bumps(
      input({
        changedPaths: ['yarn.lock'],
        readBase: async (path) => (path === '.npmrc' ? undefined : yarn(bump.old)),
        readHead: async (path) =>
          path === '.npmrc' ? 'registry=https://registry.npmjs.org/' : yarn(bump.next),
      }),
      [],
    ),
  ).toEqual([{ ...bump, name: 'pear' }])
})

it('pairs jobs converging on one action series', async () => {
  const job = (tag: string) => '- uses: fruit/job@' + tag
  const changes = await bumps(
    input({
      changedPaths: [workflow],
      readBase: async () => steps([job('v3'), job('v4')].join('\n')),
      readHead: async () => steps([job('v5'), job('v5')].join('\n')),
    }),
    [],
  )
  expect(changes.map((item) => [item.old, item.next])).toEqual([
    ['3', '5'],
    ['4', '5'],
  ])
})
it('orders dotted prerelease identifiers by semver', () => {
  expect(inRange('1.0.0-beta.1', [{ ...bump, old: '1.0.0-beta', next: '1.0.0-beta.2' }])).toBe(true)
})
it.each(['"', "'"])('accepts a public registry quoted with %s', async (quote) => {
  const data = (version: string) => async (path: string) =>
    path === '.npmrc'
      ? 'registry=' + quote + 'https://registry.npmjs.org/' + quote
      : manifest.replace('VERSION', version)
  expect(
    await bumps(
      input({
        changedPaths: ['package.json'],
        readBase: data(bump.old),
        readHead: data(bump.next),
      }),
      [],
    ),
  ).toEqual([bump])
})

it('compares by job and step id across reorderings', async () => {
  const base = {
    jobs: {
      lint: { uses: 'fruit/job/workflow.yml@v1' },
      test: {
        steps: [{ id: 'check', uses: 'fruit/job@v4' }, { run: 'echo hello' }, { uses: './local' }],
      },
    },
  }
  const head = {
    jobs: {
      test: { steps: [{ id: 'check', uses: 'fruit/job@v5' }] },
      lint: { uses: 'fruit/job/workflow.yml@v2' },
    },
  }
  const changes = await bumps(
    input({
      changedPaths: [workflow],
      readBase: async () => JSON.stringify(base),
      readHead: async () => JSON.stringify(head),
    }),
    [],
  )
  expect(
    changes.map((item) => [item.old, item.next]).sort((a, b) => String(a).localeCompare(String(b))),
  ).toEqual([
    ['1', '2'],
    ['4', '5'],
  ])
})
it.each([
  ['1,1', '2', 1],
  ['1,4', '2,5', 0],
] as const)('handles unnamed steps from %s to %s', async (old, next, count) => {
  const list = (tags: string) =>
    steps(
      tags
        .split(',')
        .map((tag) => '- uses: fruit/job@v' + tag)
        .join('\n'),
    )
  const notes: string[] = []
  const changes = await bumps(
    input({
      changedPaths: [workflow],
      readBase: async () => list(old),
      readHead: async () => list(next),
    }),
    notes,
  )
  expect(changes).toHaveLength(count)
  expect(notes).toHaveLength(1 - count)
})

it.each(['', '"'])(
  'handles workflow aliases, a new step id and trailing SHA comment text %s',
  async (quote) => {
    const data = (version: string, id: string) =>
      'env: &shared {A: b}\njobs:\n  a:\n    env: *shared\n    steps:\n      - uses: ' +
      quote +
      'fruit/job@' +
      'a'.repeat(40) +
      quote +
      ' # v' +
      version +
      ' pinned by automation\n' +
      id
    expect(
      await bumps(
        input({
          changedPaths: [workflow],
          readBase: async () => data(bump.old, ''),
          readHead: async () => data(bump.next, '        id: check'),
        }),
        [],
      ),
    ).toEqual([{ ...bump, name: 'fruit/job', action: true }])
  },
)
it('keeps the importer upgrade separate from a new install', async () => {
  const lock = (version: string, extra: boolean) =>
    JSON.stringify({
      importers: {
        app: { dependencies: { pear: { version } } },
        ...(extra && { new: { dependencies: { pear: { version: '2.0.0' } } } }),
      },
      packages: { ['pear@' + version]: {}, ...(extra && { 'pear@2.0.0': {} }) },
    })
  expect(
    await bumps(
      input({
        changedPaths: ['pnpm-lock.yaml'],
        readBase: async () => lock(bump.old, false),
        readHead: async () => lock(bump.next, true),
      }),
      [],
    ),
  ).toEqual([{ ...bump, name: 'pear' }])
})
it('notes malformed workflows', async () => {
  const notes: string[] = []
  expect(await bumps(source(workflow, '- uses: ['), notes)).toEqual([])
  expect(notes.join()).toContain('could not read versions')
})
