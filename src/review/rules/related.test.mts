import { describe, expect, it } from 'vitest'

import type { RuleReader } from './reader.mts'
import { findRelated } from './related.mts'

function reader(files: Record<string, string | undefined>): RuleReader {
  return {
    label: 'mem',
    list: async () => Object.keys(files),
    read: async (path) => files[path],
  }
}

const pkg = (name: unknown) => JSON.stringify({ name })

function candidate(name: string, files: Record<string, string | undefined>) {
  return { name, reader: reader(files), codeHint: `hint ${name}` }
}

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1 +1,2 @@',
  " import { x } from 'unrelated'",
  "+import { y } from '@acme/widgets/server'",
  '--- "@acme/ignored"',
  'diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml',
  '+++ b/.github/workflows/ci.yml',
  '+      - uses: acme/setup-thing@v1',
  '+      - uses: acme/setup-things@v1',
].join('\n')

describe('findRelated', () => {
  it('matches quoted module specifiers from root and workspace package.json files', async () => {
    const related = await findRelated(
      [
        candidate('widgets', {
          'package.json': pkg('@acme/widgets'),
          'packages/ui/package.json': pkg('@acme/ui'),
        }),
        candidate('ignored', { 'package.json': pkg('@acme/ignored') }),
        candidate('lookalike', { 'package.json': pkg('@acme/widget') }),
      ],
      DIFF,
    )
    expect(related).toEqual([{ name: 'widgets', packages: ['@acme/widgets'], where: 'src/a.ts' }])
  })

  it('matches owner/name in a uses line and escapes regex characters', async () => {
    const related = await findRelated(
      [
        candidate('setup-thing', {}),
        candidate('setup-th.ng', {}),
        candidate('dotted', { 'package.json': pkg('a.b') }),
      ],
      `${DIFF}\n+import 'axb'`,
    )
    expect(related).toEqual([
      { name: 'setup-thing', packages: [], where: '.github/workflows/ci.yml' },
    ])
  })

  it('keeps the first matching path when a package and a uses line both match', async () => {
    const related = await findRelated(
      [candidate('setup-thing', { 'package.json': pkg('@acme/widgets') })],
      DIFF,
    )
    expect(related).toEqual([
      { name: 'setup-thing', packages: ['@acme/widgets'], where: 'src/a.ts' },
    ])
  })

  it('skips the excluded repo, bad package.json files, and caps at five', async () => {
    const many = Array.from({ length: 7 }, (_v, i) =>
      candidate(`r${i}`, { 'package.json': pkg(`pkg${i}`) }),
    )
    const diff = `diff --git a/x.ts b/x.ts\n+${many.map((_c, i) => `from "pkg${i}"`).join(' ')}`
    const bad = [
      candidate('self', { 'package.json': pkg('pkg0') }),
      candidate('broken', { 'package.json': '{' }),
      candidate('nameless', { 'package.json': pkg(7) }),
      candidate('empty', { 'package.json': pkg('') }),
      candidate('missing', { 'package.json': undefined }),
    ]
    const related = await findRelated([...bad, ...many], diff, { exclude: 'self' })
    expect(related.map((item) => item.name)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4'])
  })
})

const manifest = (path: string) =>
  `diff --git a/${path} b/${path}\n-  "pear": "^1.2.0"\n+  "pear": "^1.3.0"`
const range = manifest('package.json')
const site = manifest('apps/site/package.json')
const pnpm = 'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml\n'
const direct =
  'importers:\n  .:\n    dependencies:\n      pear:\n        version: 1.5.0(peer@1.0.0)\n'
const workspace = '  apps/site:\n    devDependencies:\n      pear: 1.6.0\n'
const lockOnly =
  pnpm +
  ' importers:\n   .:\n     dependencies:\n       pear:\n-        version: 1.2.0\n+        version: 1.5.0\n snapshots:\n+  pear@1.4.0: {}'
const npm = 'diff --git a/package-lock.json b/package-lock.json\n'
const install = '     "apps/site/node_modules/pear": {\n+      "version": "1.6.0"'
const intermediate =
  '{"packages":{"node_modules/pear":{"version":"1.4.0"},"apps/node_modules/pear":{"version":"1.5.0"}}}'
const own =
  '{"packages":{"apps/site":{"dependencies":{"pear":"^1"}},"apps/site/node_modules/pear":{"version":"1.6.0"}}}'

async function selection(diff: string, files: Record<string, string | undefined>) {
  const hits = await findRelated([candidate('fruit', { 'package.json': pkg('pear') })], diff, {
    readHead: async (file) => files[file],
  })
  return hits[0]
}

it.each([
  ['unchanged lock', range, { 'pnpm-lock.yaml': direct }, '1.5.0'],
  [
    'transitive snapshot alongside a manifest bump',
    range + '\n' + pnpm + ' snapshots:\n   parent@1.0.0:\n     dependencies:\n+      pear: 1.5.0',
    {
      'pnpm-lock.yaml':
        direct + workspace + 'snapshots:\n  parent@1.0.0:\n    dependencies:\n      pear: 1.5.0',
    },
    '1.5.0',
  ],
  ['workspace', site, { 'pnpm-lock.yaml': direct + workspace }, '1.6.0'],
  [
    'direct before transitive',
    lockOnly,
    { 'pnpm-lock.yaml': direct + 'snapshots:\n  pear@1.4.0: {}' },
    '1.5.0',
  ],
  ['npm workspace', site, { 'package-lock.json': own }, '1.6.0'],
  [
    'direct and nested npm installs',
    npm +
      install +
      '\n' +
      install.replace('apps/site', 'node_modules/basket').replace('1.6.0', '1.7.0'),
    { 'package-lock.json': own },
    '1.6.0',
  ],
  ['npm lock only', npm + install, { 'package-lock.json': own }, '1.6.0'],
  ['manifest and lock', range + '\n' + lockOnly, { 'pnpm-lock.yaml': direct }, '1.5.0'],
] as const)('pins the changed importer for %s', async (_, diff, files, version) => {
  expect((await selection(diff, files))?.pin?.tags).toEqual(['pear@' + version, 'v' + version])
})

it.each([
  [
    'pnpm hunk without an importer',
    pnpm + '@@ -14,3 +14,3 @@\n       pear:\n+        version: 1.5.0',
    { 'pnpm-lock.yaml': direct + workspace },
  ],
  [
    'invalid importer path',
    lockOnly.replace('   .:', '   ../other:'),
    { 'pnpm-lock.yaml': direct },
  ],
  ['no lockfile', range, {}],
  ['missing head lock', lockOnly, {}],
  ['npm install without importer', npm + install, { 'package-lock.json': intermediate }],
  [
    'nested install',
    npm + install.replace('apps/site', 'node_modules/basket'),
    { 'package-lock.json': own },
  ],
  ['Yarn range', range, { 'yarn.lock': 'pear@^1.3.0:\n  version "1.5.0"' }],
  ['several lockfiles in one project', range, { 'pnpm-lock.yaml': direct, 'yarn.lock': 'text' }],
  [
    'two changed locks',
    npm + '     "packages": {\n' + install + '\n' + pnpm + '+  pear@1.4.0: {}',
    { 'package-lock.json': own, 'pnpm-lock.yaml': direct },
  ],
  ['no matching importer', site, { 'pnpm-lock.yaml': direct }],
  ['intermediate and root installs', site, { 'package-lock.json': intermediate }],
  [
    'different project lock',
    manifest('one/package.json') +
      '\n' +
      pnpm.replaceAll('pnpm-lock.yaml', 'two/pnpm-lock.yaml') +
      '+  pear@1.4.0: {}',
    { 'one/pnpm-lock.yaml': direct, 'two/pnpm-lock.yaml': direct },
  ],
  ['multiple locks', range, { 'pnpm-lock.yaml': direct, 'package-lock.json': own }],
  [
    'two importer versions',
    range,
    { 'pnpm-lock.yaml': direct + '    devDependencies:\n      pear: 1.7.0' },
  ],
  [
    'snapshot only',
    pnpm + '+  pear@1.4.0: {}',
    { 'pnpm-lock.yaml': direct + 'snapshots:\n  pear@1.4.0: {}' },
  ],
  ['legacy npm', range, { 'package-lock.json': '{"dependencies":{"pear":{"version":"1.5.0"}}}' }],
  [
    'Yarn',
    'diff --git a/yarn.lock b/yarn.lock\n pear@^1.0.0:\n+  version "1.2.0"',
    { 'yarn.lock': 'pear@^1.0.0:\n  version "1.2.0"' },
  ],
  ['bad lock', range, { 'package-lock.json': '{' }],
  [
    'untrusted value',
    range,
    { 'pnpm-lock.yaml': direct.replace('1.5.0(peer@1.0.0)', '1.5.0 untrusted') },
  ],
] as const)('declines to pin for %s', async (_, diff, files) => {
  const hit = await selection(diff, files)
  expect(hit?.pin?.tags).toBeUndefined()
  expect(hit?.notes).toEqual([expect.stringMatching(/^pear: version not pinned \([a-z-]+\)$/u)])
})

it.each([
  ['agree', '1.5.0', '^1', ['pear@1.5.0', 'v1.5.0']],
  ['disagree', '1.6.0', '^1', undefined],
  ['include a range mismatch', '1.5.0', '^2', undefined],
] as const)('checks all importers when they %s', async (_, version, spec, tags) => {
  const hit = await selection(range + '\n' + site, {
    'pnpm-lock.yaml': direct + workspace.replace('1.6.0', version),
    'apps/site/package.json': JSON.stringify({ devDependencies: { pear: spec } }),
  })
  expect(hit?.pin?.tags).toEqual(tags)
  expect(hit?.notes).toEqual(tags ? undefined : ['pear: version not pinned (ambiguous-importer)'])
})

const family = candidate('fruit', {
  'package.json': pkg('pear'),
  'packages/apple/package.json': pkg('apple'),
})
const grouped = range + '\n+ "apple": "^1.3.0"'
const shared = direct + '      apple: 1.5.0'

it.each([
  ['agree', shared, ['pear@1.5.0', 'apple@1.5.0', 'v1.5.0']],
  ['disagree', direct + '      apple: 1.6.0', undefined],
  ['lack a direct entry', direct, undefined],
] as const)('checks packages from one repository when they %s', async (_, lock, tags) => {
  const reads: string[] = []
  const [hit] = await findRelated([family], grouped, {
    readHead: async (path) => {
      reads.push(path)
      return path === 'pnpm-lock.yaml' ? lock : undefined
    },
  })
  expect(hit?.pin?.tags).toEqual(tags)
  expect(reads.filter((path) => path === 'pnpm-lock.yaml')).toHaveLength(1)
})

it.each([
  [shared.replaceAll('1.5.0', '1.2.0'), ['pear@1.2.0', 'apple@1.2.0', 'v1.2.0']],
  [direct + '      apple: 1.2.0', undefined],
] as const)('requires a shared base for a release diff with %s', async (base, tags) => {
  const [hit] = await findRelated([family], grouped, {
    readHead: async (path) => (path === 'pnpm-lock.yaml' ? shared : undefined),
    readBase: async (path) => (path === 'pnpm-lock.yaml' ? base : undefined),
  })
  expect(hit?.pin?.tags).toEqual(['pear@1.5.0', 'apple@1.5.0', 'v1.5.0'])
  expect(hit?.pin?.baseTags).toEqual(tags)
})

it('does not pick a release for one of several changed packages in a single clone', async () => {
  const fruit = candidate('fruit', {
    'package.json': pkg('pear'),
    'packages/apple/package.json': pkg('apple'),
  })
  const [hit] = await findRelated([fruit], range + '\n+ "apple": "2.0.0"')
  expect(hit?.pin).toBeUndefined()
  expect(hit?.notes).toEqual([
    'pear: version not pinned (multiple-packages)',
    'apple: version not pinned (multiple-packages)',
  ])
})

it('selects a dependency without a head reader but cannot pin it', async () => {
  const [hit] = await findRelated([candidate('fruit', { 'package.json': pkg('pear') })], range)
  expect(hit?.notes).toEqual(['pear: version not pinned (missing-lockfile)'])
})

it('shares the parsed head lock across independent dependency repositories', async () => {
  const files: string[] = []
  const hits = await findRelated(
    [
      candidate('tree', { 'package.json': pkg('pear') }),
      candidate('vine', { 'package.json': pkg('grape') }),
    ],
    range + '\n+  "grape": "2.0.0"\n+}',
    {
      readHead: async (file) => {
        files.push(file)
        return file === 'pnpm-lock.yaml' ? direct + '      grape: 2.0.0' : undefined
      },
    },
  )
  expect(hits.map((hit) => hit.pin?.tags)).toEqual([
    ['pear@1.5.0', 'v1.5.0'],
    ['grape@2.0.0', 'v2.0.0'],
  ])
  expect(files.filter((file) => file === 'pnpm-lock.yaml')).toHaveLength(1)
})

it.each([
  ['plain', 'dependencies', undefined, true],
  ['dev', 'devDependencies', 'pear', true],
  ['legacy peer', 'peerDependencies', undefined, false],
  ['optional', 'optionalDependencies', undefined, false],
  ['aliased', 'dependencies', 'plum', false],
  ['aliased peer', 'peerDependencies', 'plum', false],
  ['transitive', 'dependencies', undefined, false],
] as const)(
  'checks the npm importer and install identity for %s',
  async (kind, section, name, eligible) => {
    const lock = JSON.stringify({
      packages: {
        'apps/site': { [section]: { [kind === 'transitive' ? 'basket' : 'pear']: '^1.0.0' } },
        'apps/site/node_modules/pear': { name, version: '1.6.0' },
      },
    })
    for (const diff of [site, npm + install]) {
      const hit = await selection(diff, { 'package-lock.json': lock })
      if (eligible) expect(hit?.pin?.tags).toEqual(['pear@1.6.0', 'v1.6.0'])
      else {
        expect(hit?.pin).toBeUndefined()
        expect(hit?.notes).toEqual(['pear: version not pinned (no-direct-version)'])
      }
    }
  },
)

it.each([
  ['peer', direct.replace('dependencies:', 'peerDependencies:')],
  ['optional', direct.replace('dependencies:', 'optionalDependencies:')],
  ['alias', direct.replace('version:', 'name: plum\n        version:')],
  ['multiple versions', direct + '    devDependencies:\n      pear: 1.6.0'],
])('declines a pnpm %s entry', async (_, lock) => {
  const hit = await selection(range, { 'pnpm-lock.yaml': lock })
  expect(hit?.pin).toBeUndefined()
  expect(hit?.notes).toEqual(['pear: version not pinned (no-direct-version)'])
})

it.each(['npm-shrinkwrap.json', 'apps/npm-shrinkwrap.json', 'apps/site/npm-shrinkwrap.json'])(
  'declines an npm pin when %s takes precedence',
  async (path) => {
    const hit = await selection(site, { [path]: '', 'package-lock.json': own })
    expect(hit?.pin).toBeUndefined()
    expect(hit?.notes).toEqual(['pear: version not pinned (npm-shrinkwrap)'])
  },
)

it.each([
  ['pear', ['pear'], ['pear@1.5.0', 'v1.5.0']],
  ['apple', ['pear', 'apple'], undefined],
] as const)(
  'counts distinct package names with a second manifest for %s',
  async (name, packages, tags) => {
    const fruit = candidate('fruit', { 'package.json': pkg('pear'), 'sub/package.json': pkg(name) })
    const [hit] = await findRelated([fruit], range + '\n+ "apple": "2.0.0"', {
      readHead: async (path) => (path === 'pnpm-lock.yaml' ? direct : undefined),
    })
    expect(hit?.packages).toEqual(packages)
    expect(hit?.pin?.tags).toEqual(tags)
  },
)

it.each([
  [range, 'package.json', 'dependencies', '^2', false],
  [lockOnly, 'package.json', 'devDependencies', '~1.4.0', false],
  [lockOnly, 'package.json', 'dependencies', 'catalog:', true],
  [lockOnly, 'package.json', 'dependencies', 'latest', true],
  [site, 'apps/site/package.json', 'dependencies', '>=1.6 <2', true],
  [site, 'apps/site/package.json', 'devDependencies', '1.5.0', false],
  [range, 'package.json', 'dependencies', '^1.3', true],
] as const)(
  'checks the head manifest %s at %s for %s range %s',
  async (diff, path, section, spec, matches) => {
    const hit = await selection(diff, {
      [path]: JSON.stringify({ [section]: { pear: spec } }),
      ...(diff === site ? { 'package-lock.json': own } : { 'pnpm-lock.yaml': direct }),
    })
    if (matches) expect(hit?.pin?.name).toBe('pear')
    else {
      expect(hit?.pin).toBeUndefined()
      expect(hit?.notes).toEqual(['pear: version not pinned (manifest-lock-mismatch)'])
    }
  },
)

const siblingBumps = ['one', 'two']
  .map(
    (dir) =>
      manifest(dir + '/package.json') +
      '\n' +
      lockOnly.replaceAll('pnpm-lock.yaml', dir + '/pnpm-lock.yaml'),
  )
  .join('\n')
const discoveredSibling = [
  manifest('one/package.json'),
  pnpm.replaceAll('pnpm-lock.yaml', 'two/pnpm-lock.yaml') +
    '@@ -24,3 +24,3 @@\n       pear:\n         specifier: ^1\n-        version: 1.4.0\n+        version: 1.5.0',
].join('\n')

it.each([
  ['known siblings agree', siblingBumps, '1.5.0', ['pear@1.5.0', 'v1.5.0']],
  ['known siblings disagree', siblingBumps, '1.6.0', undefined],
  ['discovered sibling agrees', discoveredSibling, '1.5.0', ['pear@1.5.0', 'v1.5.0']],
  ['discovered sibling disagrees', discoveredSibling.replace('1.5.0', '1.6.0'), '1.6.0', undefined],
] as const)('checks sibling lockfiles independently when %s', async (_, diff, version, tags) => {
  const hit = await selection(diff, {
    'one/pnpm-lock.yaml': direct,
    'two/pnpm-lock.yaml': direct.replace('1.5.0', version),
  })
  expect(hit?.pin?.tags).toEqual(tags)
  expect(hit?.packages).toEqual(['pear'])
})

it.each([
  ['1.5.0', ['pear@1.5.0', 'v1.5.0']],
  ['1.6.0', undefined],
] as const)('checks an unidentified pnpm importer locking %s', async (version, tags) => {
  const diff = [
    range,
    site,
    pnpm +
      '@@ -24,3 +24,3 @@\n       pear:\n         specifier: ^1\n-        version: 1.4.0\n+        version: ' +
      version,
  ].join('\n')
  const hit = await selection(diff, {
    'pnpm-lock.yaml':
      direct +
      workspace.replace('1.6.0', '1.5.0') +
      '  unrelated: {}\n  three:\n    dependencies:\n      pear: ' +
      version,
  })
  expect(hit?.pin?.tags).toEqual(tags)
  expect(hit?.packages).toEqual(['pear'])
})

it('declines an unidentified importer in an unreadable lockfile', async () => {
  const hit = await selection(range + '\n' + pnpm + '+      pear: 1.5.0', { 'pnpm-lock.yaml': '{' })
  expect(hit?.notes).toEqual(['pear: version not pinned (ambiguous-importer)'])
})

it.each(['optionalDependencies', 'peerDependencies'])(
  'declines when an unidentified sibling bump could belong to %s',
  async (section) => {
    const hit = await selection(discoveredSibling.replace('1.5.0', '1.6.0'), {
      'one/pnpm-lock.yaml': direct,
      'two/pnpm-lock.yaml': direct + workspace.replace('devDependencies', section),
    })
    expect(hit?.pin).toBeUndefined()
    expect(hit?.notes).toEqual(['pear: version not pinned (ambiguous-importer)'])
  },
)
