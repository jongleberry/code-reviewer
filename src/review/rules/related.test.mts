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

it('keeps all workspace tag candidates and prefers resolved versions over manifest ranges', async () => {
  const diff = [
    'diff --git a/package-lock.json b/package-lock.json',
    '     "node_modules/@orchard/pear": {',
    '+      "version": "1.2.3",',
    '+    "node_modules/basket/node_modules/@orchard/pear": {',
    '+      "version": "1.0.0",',
    'diff --git a/package.json b/package.json',
    '+  "@orchard/pear": "^1.2.0",',
    '+  "plum": "2.0.0"',
  ].join('\n')
  const hits = await findRelated(
    [
      candidate('fruit', {
        'packages/pear/package.json': pkg('@orchard/pear'),
        'packages/plum/package.json': pkg('plum'),
      }),
    ],
    diff,
    {
      readHead: async (path) =>
        reader({
          'package-lock.json':
            '{"packages":{"node_modules/@orchard/pear":{"version":"1.2.3"},"node_modules/plum":{"version":"2.0.0"}}}',
        }).read(path),
    },
  )
  expect(hits[0]?.tags).toEqual(['@orchard/pear@1.2.3', 'plum@2.0.0', 'v1.2.3', 'v2.0.0'])
})

it('prefers a nested npm install over its requested range in a lockfile-only bump', async () => {
  const diff = [
    'diff --git a/package-lock.json b/package-lock.json',
    '+        "plum": "^2.0.0",',
    '+    "node_modules/basket/node_modules/plum": {',
    '+      "version": "2.1.3",',
  ].join('\n')
  const hits = await findRelated([candidate('fruit', { 'package.json': pkg('plum') })], diff, {
    readHead: async (path) =>
      reader({
        'package-lock.json':
          '{"packages":{"node_modules/basket/node_modules/plum":{"version":"2.1.3"},"node_modules/plum":{"version":"3.0.0"}}}',
      }).read(path),
  })
  expect(hits[0]?.tags).toEqual(['plum@2.1.3', 'v2.1.3'])
})

const range = 'diff --git a/package.json b/package.json\n-  "pear": "^1.2.0"\n+  "pear": "^1.3.0"'
const pnpm = 'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml\n'
const direct =
  'importers:\n  .:\n    dependencies:\n      pear:\n        specifier: ^1.3.0\n        version: 1.5.0(peer@1.0.0)\n'
const snapshots = 'snapshots:\n  pear@1.4.0: {}\n'
it.each([
  [
    'direct before transitive',
    pnpm + '       pear:\n-        version: 1.3.0\n+        version: 1.5.0\n+  pear@1.4.0: {}',
    'pnpm-lock.yaml',
    direct + snapshots,
    '1.5.0',
  ],
  [
    'lockfile-only workspace importer',
    pnpm + '       pear:\n-        version: 1.3.0\n+        version: 1.6.0\n+  pear@1.4.0: {}',
    'pnpm-lock.yaml',
    direct +
      '  apps/other: {}\n  apps/site:\n    dependencies:\n      pear: {version: 1.6.0}\n' +
      snapshots,
    '1.6.0',
  ],
  [
    'direct locator after a transitive snapshot',
    pnpm + '+  pear@1.4.0: {}\n+  pear@1.5.0: {}',
    'pnpm-lock.yaml',
    direct + snapshots + '  pear@1.5.0: {}\n',
    '1.5.0',
  ],
  [
    'compound Yarn range',
    range.replace('^1.3.0', '^1.3.0 || ^2.0.0'),
    'yarn.lock',
    'pear@^1.3.0:\n  version "1.3.1"\n"pear@^1.3.0 || ^2.0.0":\n  version "2.1.0"',
    '2.1.0',
  ],
  [
    'npm v1',
    'diff --git a/package-lock.json b/package-lock.json\n     "pear": {\n+      "version": "1.5.0"',
    'package-lock.json',
    '{"lockfileVersion":1,"dependencies":{"pear":{"version":"1.5.0"}}}',
    '1.5.0',
  ],
  [
    'pnpm v6',
    range,
    'pnpm-lock.yaml',
    'dependencies:\n  pear: {version: 1.5.0}\npackages:\n  /pear@1.5.0: {}',
    '1.5.0',
  ],
  [
    'standalone locator',
    pnpm + '+  /pear@1.5.0: {}',
    'pnpm-lock.yaml',
    'packages: {/pear@1.5.0: {}}',
    '1.5.0',
  ],
  [
    'nested npm v1',
    'diff --git a/package-lock.json b/package-lock.json\n         "pear": {\n+          "version": "2.0.0"',
    'package-lock.json',
    '{"dependencies":{"pear":{"version":"1.0.0"},"fruit":{"dependencies":{"pear":{"version":"2.0.0"}}}}}',
    '2.0.0',
  ],
  ['unchanged pnpm lock', range, 'pnpm-lock.yaml', direct, '1.5.0'],
  [
    'unchanged npm lock',
    range,
    'package-lock.json',
    '{"packages":{"node_modules/pear":{"version":"1.5.0"}}}',
    '1.5.0',
  ],
  [
    'unchanged Yarn lock',
    range,
    'yarn.lock',
    'pear@^1.0.0:\n  version "1.1.0"\npear@^1.3.0:\n  version "1.5.0"',
    '1.5.0',
  ],
  ['lockfile only', pnpm + '+  pear@1.4.0: {}', 'pnpm-lock.yaml', snapshots, '1.4.0'],
  [
    'workspace importer',
    range.replaceAll('package.json', 'apps/site/package.json'),
    'pnpm-lock.yaml',
    direct + '  apps/site:\n    devDependencies:\n      pear: 1.6.0\n',
    '1.6.0',
  ],
  [
    'manifest release metadata',
    range + '\n+  "version": "1.0.0",\n+  "description": "fruit"',
    'pnpm-lock.yaml',
    direct,
    '1.5.0',
  ],
  ['no lockfile', range, '', '', '1.3.0'],
])('selects the head release for %s', async (_, diff, path, contents, version) => {
  const hits = await findRelated([candidate('fruit', { 'package.json': pkg('pear') })], diff, {
    readHead: async (file) => (file === path ? contents : undefined),
  })
  expect(hits[0]?.tags).toEqual(['pear@' + version, 'v' + version])
  if (!path) expect(hits[0]?.notes).toEqual(['pear: no head lockfile, using manifest range ^1.3.0'])
})

it.each([
  [
    range.replaceAll('package.json', 'apps/leaf/package.json'),
    'pnpm-lock.yaml',
    direct,
    'unresolved in head pnpm-lock.yaml',
  ],
  [range.replace('^1.3.0', '>2.0.0'), '', '', 'no head lockfile, cannot pin manifest range >2.0.0'],
  [
    range,
    'package-lock.json',
    '{"dependencies":{"other":{"version":"1.0.0"}}}',
    'unresolved in head package-lock.json',
  ],
  [
    'diff --git a/package-lock.json b/package-lock.json\n     "pear": {\n+      "version": "1.5.0"',
    'package-lock.json',
    '{"dependencies":{"pear":{"version":"1.0.0"}}}',
    'unresolved in head package-lock.json',
  ],
  [range, 'pnpm-lock.yaml', snapshots, 'unresolved in head pnpm-lock.yaml'],
  [range, 'package-lock.json', '{"packages":{}}', 'unresolved in head package-lock.json'],
  [range, 'package-lock.json', '{', 'could not read head package-lock.json'],
  [
    'diff --git a/yarn.lock b/yarn.lock\n pear@^1.0.0:\n+  version "1.2.0"',
    'yarn.lock',
    'other@1:\n  version "1.2.0"',
    'unresolved in head yarn.lock',
  ],
  [pnpm + '+  pear@1.4.0: {}', '', '', 'missing head lockfile'],
])('avoids guessing a tag for %s with %s %s', async (diff, file, contents, reason) => {
  const hits = await findRelated([candidate('fruit', { 'package.json': pkg('pear') })], diff, {
    readHead: async (path) => (path === file ? contents : undefined),
  })
  expect(hits[0]?.tags).toBeUndefined()
  expect(hits[0]?.notes).toEqual(['pear: ' + reason])
})

it('resolves sibling lockfiles independently for the same package', async () => {
  const diff = ['one', 'two']
    .map(
      (dir, i) =>
        pnpm.replaceAll('pnpm-lock.yaml', dir + '/pnpm-lock.yaml') + '+  pear@1.' + i + '.0: {}',
    )
    .join('\n')
  const hits = await findRelated([candidate('fruit', { 'package.json': pkg('pear') })], diff, {
    readHead: async (path) =>
      reader({
        'one/pnpm-lock.yaml': 'packages: {pear@1.0.0: {}}',
        'two/pnpm-lock.yaml': 'packages: {pear@1.1.0: {}}',
      }).read(path),
  })
  expect(hits[0]?.tags).toEqual(['pear@1.0.0', 'pear@1.1.0', 'v1.0.0', 'v1.1.0'])
})

it.each(['^1.3.0+build.7', '~>1.3.0', '  >= 1.3.0 '])(
  'labels the inclusive bound of %s without a lockfile',
  async (spec) => {
    const hits = await findRelated(
      [candidate('fruit', { 'package.json': pkg('pear') })],
      range.replace('^1.3.0', spec),
    )
    expect(hits[0]?.tags).toEqual(['pear@1.3.0', 'v1.3.0'])
    expect(hits[0]?.notes).toEqual(['pear: no head lockfile, using manifest range ' + spec])
  },
)
