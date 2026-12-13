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
    const diff = `diff --git a/x.ts b/x.ts\n+${many.map((_c, i) => `import "pkg${i}";`).join(' ')}`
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
  ['multiple projects', site + '\n' + range, { 'pnpm-lock.yaml': direct + workspace }],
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

it.each([
  ['fixtures', 'test.rs', 'let path = "fixture";'],
  ...['fixtures', '__fixtures__', '__tests__', 'test', 'tests'].map((dir) => [
    dir,
    'a.ts',
    'import "fixture"',
  ]),
  ['private', 'a.js', 'require("fixture")'],
  ['published', 'test.rs', 'let path = "fixture";'],
  ['published', 'a.ts', 'const path = "fixture"'],
  ['published', 'a.ts', '// import "fixture"'],
  ['published', 'a.ts', 'obj.require?.("fixture")'],
  ['published', 'a.ts', 'obj.require("fixture")'],
  ['published', 'a.ts', 'other("fixture")'],
  ['published', 'a.ts', 'require(variable); const x = "fixture"'],
  ['published', 'a.ts', 'import(variable); const x = "fixture"'],
  ['published', 'a.ts', 'export { x }; const x = "fixture"'],
  ['published', 'a.ts', 'const broken = { key: "fixture"'],
])('ignores %s package in %s with %s', async (dir, path, code) => {
  const files = {
    [`src/${dir}/nested/package.json`]: JSON.stringify({
      name: 'fixture',
      private: dir === 'private',
    }),
  }
  expect(
    await findRelated([candidate('repo', files)], `diff --git a/${path} b/${path}\n+${code}`),
  ).toEqual([])
})

it.each([
  ['a.ts', 'import type { Pear } from "pear"'],
  ['a.jsx', 'export { x } from "pear/x"'],
  ['a.mts', 'export * from "pear"'],
  ['a.cjs', 'const x = require("pear")'],
  ['a.tsx', 'const x = <X load={() => import(\n+ "pear")} />'],
  ['a.js', 'import "pear"'],
  ['a.js', 'import "pear"; const App = () => <div />'],
  ['a.ts', 'import "pear"; @component class Example {}'],
  ['a.ts', 'type T = import("pear").T'],
  ['a.ts', 'class X { accessor n = 0 }; require?.("pear")'],
  ['a.ts', 'class X { accessor n = 0 }; import("pear" as string)'],
  ['a.ts', 'require((<string>"pear")! satisfies string)'],
  ['a.ts', '(require as NodeRequire)("pear")'],
  ['a.cts', 'import pear = require("pear")'],
  ['package.json', '  "pear": "workspace:*"'],
])('matches published packages in %s with %s', async (path, code) => {
  expect(await selection(`diff --git a/${path} b/${path}\n+${code}`, {})).toEqual({
    name: 'fruit',
    packages: ['pear'],
    where: path,
  })
})

it.each([
  ['inside a comment', '/*\nimport "pear"\n*/\nimport "pear"', false],
  ['inside a function', 'function f() {\nrequire("pear")\n}', true],
] as const)('checks only patch lines %s', async (_, source, expected) => {
  const diff = `diff --git a/a.ts b/a.ts\n@@ -1,0 +2 @@\n+${source.split('\n')[1]}`
  const hit = await selection(diff, { 'a.ts': source })
  expect(hit?.packages ?? []).toEqual(expected ? ['pear'] : [])
})

it('uses the base for deleted specifiers and falls back to patch syntax on a failed read', async () => {
  const diff = 'diff --git a/a.ts b/a.ts\n@@ -2 +2 @@\n- "pear")\n+import "plum"'
  const hits = await findRelated(
    [candidate('fruit', { 'package.json': pkg('pear'), 'p/package.json': pkg('plum') })],
    diff,
    {
      readBase: async () => 'require(\n "pear")',
      readHead: async () => {
        throw new Error('unavailable')
      },
    },
  )
  expect(hits).toEqual([{ name: 'fruit', packages: ['pear', 'plum'], where: 'a.ts' }])
})

it.each([
  ['package.json', false, ['pear@1.5.0', 'v1.5.0']],
  ['package.json', true, []],
  ['test/package.json', false, []],
] as const)('pins only installable packages from %s (private=%s)', async (path, hidden, tags) => {
  const files = { [path]: JSON.stringify({ name: 'pear', private: hidden }) }
  const hits = await findRelated([candidate('fruit', files)], range, {
    readHead: async (file) => (file === 'pnpm-lock.yaml' ? direct : undefined),
  })
  expect(hits.flatMap((hit) => hit.pin?.tags)).toEqual(tags)
})

it('reads each side of a Git-quoted rename at its own decoded path', async () => {
  const diff = String.raw`diff --git "a/old\303\251.ts" "b/new\303\251.ts"
@@ -2 +2 @@
- "pear")
+ "plum")`
  const hits = await findRelated(
    [candidate('fruit', { 'package.json': pkg('pear'), 'p/package.json': pkg('plum') })],
    diff,
    {
      readBase: async (path) => (path === 'oldé.ts' ? 'require(\n "pear")' : undefined),
      readHead: async (path) => (path === 'newé.ts' ? 'require(\n "plum")' : undefined),
    },
  )
  expect(hits).toEqual([{ name: 'fruit', packages: ['pear', 'plum'], where: 'newé.ts' }])
})

it.each([
  [
    'JSX text',
    'a.tsx',
    'const x = <code>require("fixture")</code>',
    'class State { accessor value = 0 }',
    false,
  ],
  [
    'JSX expression',
    'a.tsx',
    'const x = <code>{require("fixture")}</code>',
    'class State { accessor value = 0 }',
    true,
  ],
  ['deep head', 'a.js', 'import "fixture"', '('.repeat(20000), true],
  ['deep fragment', 'a.js', '('.repeat(20000) + '"fixture"', undefined, false],
  ['Flow head', 'a.js', 'import x from "fixture"', 'type X = {| x: string |}', true],
  ['broken head', 'a.js', 'import "fixture"', 'const bad = ;', true],
  ['broken base', 'a.ts', 'export { x } from "fixture"', 'const bad = ;', true],
  ['fragment', 'a.ts', '} require("fixture")', undefined, true],
  ['dynamic fragment', 'a.js', 'import("fixture"); }', undefined, true],
  ['export fragment', 'a.js', '} export * from "fixture/sub"', undefined, true],
  ['comment fragment', 'a.js', '} // import "fixture"', undefined, false],
  ['string fragment', 'a.ts', '} const x = "fixture"', undefined, false],
  ['outside patch', 'a.ts', 'const x = "fixture"', 'import "fixture"; }', false],
  ['Rust string', 'test.rs', 'let path = "fixture";', undefined, false],
] as const)(
  'recovers visible module references for %s',
  async (kind, path, code, prefix, matches) => {
    const base = kind === 'broken base'
    const header = base ? '@@ -2 +1,0 @@\n-' : '@@ -1,0 +2 @@\n+'
    const diff = `diff --git a/${path} b/${path}\n${header}${code}`
    const source = prefix === undefined ? undefined : `${prefix}\n${code}`
    const hits = await findRelated([candidate('repo', { 'package.json': pkg('fixture') })], diff, {
      readHead: async () => source,
      readBase: async () => source,
    })
    expect(hits).toEqual(matches ? [{ name: 'repo', packages: ['fixture'], where: path }] : [])
  },
)
