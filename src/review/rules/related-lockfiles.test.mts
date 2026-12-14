import { expect, it } from 'vitest'
import { findRelated } from './related.mts'

const fruit = {
  name: 'fruit',
  codeHint: 'fruit',
  reader: {
    label: 'fruit',
    list: async () => ['package.json'],
    read: async () => '{"name":"pear"}',
  },
}

const header = (path: string) => `diff --git a/${path} b/${path}\n`
const bump =
  '       pear:\n         specifier: ^1\n-        version: 1.2.0\n+        version: 1.5.0'
const root = ' importers:\n   .:\n     dependencies:\n' + bump
const declared = root.replace('   .:', '   apps/site:')
const discovered = root + '\n@@ -24,3 +24,3 @@\n' + bump
const manifest = (dir: string) => header(dir + 'apps/site/package.json') + '+  "pear": "^1"'
const lock =
  'importers:\n  .:\n    dependencies:\n      pear: 1.5.0\n  apps/site:\n    dependencies:\n      pear: 1.5.0'
const npmLock =
  '{"packages":{"apps/site":{"dependencies":{"pear":"^1"}},"apps/site/node_modules/pear":{"version":"1.5.0"}}}'

function layouts(dir: string) {
  const path = dir + 'pnpm-lock.yaml'
  const npm = dir + 'package-lock.json'
  const files = { [path]: lock }
  return [
    { source: 'manifest', diff: manifest(dir), files },
    {
      source: 'relocated pnpm lock',
      diff: header(dir + 'locks/pnpm-lock.yaml') + declared.replace('apps/site', '../apps/site'),
      files: { [dir + 'locks/pnpm-lock.yaml']: lock.replace('apps/site', '../apps/site') },
    },
    { source: 'declared pnpm importer', diff: header(path) + declared, files },
    { source: 'discovered pnpm importer', diff: header(path) + discovered, files },
    {
      source: 'npm install',
      diff: header(npm) + '     "apps/site/node_modules/pear": {\n+      "version": "1.5.0"',
      files: { [npm]: npmLock },
    },
  ]
}

const associations = ['', 'two/'].flatMap((dir) => {
  const inputs = layouts(dir)
  if (dir) {
    const sibling = header('one/pnpm-lock.yaml') + root
    const relocated = header('two/locks/pnpm-lock.yaml')
    const relocatedFiles = {
      'one/locks/pnpm-lock.yaml': lock.replace('  .:', '  ..:'),
      'two/locks/pnpm-lock.yaml': lock
        .replace('  .:', '  ..:')
        .replace('apps/site', '../apps/site'),
    }
    const first = header('one/locks/pnpm-lock.yaml') + root.replace('   .:', '   ..:') + '\n'
    inputs.push(
      {
        source: 'sibling manifest with a transitive snapshot',
        diff:
          sibling +
          '\n' +
          manifest(dir) +
          '\n' +
          header('two/pnpm-lock.yaml') +
          ' snapshots:\n+  pear@1.5.0: {}',
        files: {
          'one/pnpm-lock.yaml': lock,
          'two/pnpm-lock.yaml': lock + '\nsnapshots:\n  pear@1.5.0: {}',
        },
      },
      {
        source: 'declared relocated siblings',
        diff: first + relocated + declared.replace('apps/site', '../apps/site'),
        files: relocatedFiles,
      },
      {
        source: 'discovered relocated sibling',
        diff: first + relocated + '@@ -24,3 +24,3 @@\n' + bump,
        files: relocatedFiles,
      },
    )
    inputs.push({
      source: 'importer discovered in a sibling lock',
      diff: sibling + '\n' + header('two/pnpm-lock.yaml') + '@@ -24,3 +24,3 @@\n' + bump,
      files: { 'one/pnpm-lock.yaml': lock, 'two/pnpm-lock.yaml': lock },
    })
  }
  const extras = [
    { path: 'none', pin: true },
    ...(dir
      ? [
          { path: 'pnpm-lock.yaml', pin: false },
          { path: 'package-lock.json', pin: false },
        ]
      : []),
    { path: dir + 'apps/site-other/pnpm-lock.yaml', pin: true },
    { path: dir + 'apps/site/sub/yarn.lock', pin: true },
    ...[...new Set(['', dir, dir + 'apps/', dir + 'apps/site/'])].flatMap((level) => [
      { path: level + 'npm-shrinkwrap.json', pin: false },
      { path: level + 'yarn.lock', pin: false },
    ]),
    { path: dir + 'apps/pnpm-lock.yaml', pin: false },
    { path: dir + 'apps/site/package-lock.json', pin: false },
    { path: dir + 'apps/site/pnpm-lock.yaml', pin: false },
  ]
  return inputs.flatMap((input) => extras.map((extra) => ({ ...input, ...extra, dir: dir || '.' })))
})

const localPath = 'apps/site/pnpm-lock.yaml'
const localChange = header(localPath) + root
const localFiles = { [localPath]: lock }
const parentChange = header('pnpm-lock.yaml') + declared
const ranges = header('package.json') + '+  "pear": "^1"\n' + manifest('') + '\n'
const specifier =
  header('pnpm-lock.yaml') +
  ' importers:\n   apps/two:\n     dependencies:\n       pear:\n-        specifier: ^1\n+        specifier: ^1.2'
const ownerless =
  header('pnpm-lock.yaml') + '       pear:\n-        specifier: ^1\n+        specifier: ^1.2'
const npmRange = '       "dependencies": {\n-        "pear": "^1"\n+        "pear": "^1.2"'
const workspaceRange =
  header('package-lock.json') + '   "packages": {\n     "apps/two": {\n' + npmRange
function rangeFiles(version: string) {
  const packages: Record<string, unknown> = {}
  for (const dir of ['', 'apps/site', 'apps/two', 'untouched']) {
    packages[dir] = { dependencies: { pear: '^1.2' } }
    packages[(dir ? dir + '/' : '') + 'node_modules/pear'] = {
      version: dir === 'apps/two' ? version : dir === 'untouched' ? '1.3.0' : '1.5.0',
    }
  }
  return { 'package-lock.json': JSON.stringify({ packages }) }
}

const cases = [
  ...associations,
  ...[
    {
      source: 'ownerless pnpm specifier with agreeing importers',
      edit: ownerless,
      files: { 'pnpm-lock.yaml': lock },
      pin: true,
    },
    {
      source: 'ownerless pnpm specifier with a conflicting importer',
      edit: ownerless,
      files: { 'pnpm-lock.yaml': lock + '\n  apps/two:\n    dependencies:\n      pear: 1.6.0' },
      pin: false,
    },
    {
      source: 'ownerless pnpm specifier and version bump',
      edit: ownerless + '\n-        version: 1.2.0\n+        version: 1.5.0',
      files: { 'pnpm-lock.yaml': lock },
      pin: true,
    },
    {
      source: 'pnpm specifier only',
      edit: specifier,
      files: {
        'pnpm-lock.yaml':
          lock +
          '\n  apps/two:\n    dependencies:\n      pear: 1.5.0\n  untouched:\n    dependencies:\n      pear: 1.3.0',
      },
      pin: true,
    },
    {
      source: 'conflicting pnpm specifier',
      edit: specifier,
      files: { 'pnpm-lock.yaml': lock + '\n  apps/two:\n    dependencies:\n      pear: 1.6.0' },
      pin: false,
    },
    { source: 'npm workspace range', edit: workspaceRange, files: rangeFiles('1.5.0'), pin: true },
    {
      source: 'conflicting npm workspace range',
      edit: workspaceRange,
      files: rangeFiles('1.6.0'),
      pin: false,
    },
    {
      source: 'npm range without owner',
      edit: header('package-lock.json') + npmRange,
      files: rangeFiles('1.5.0'),
      pin: false,
    },
  ].map(({ source, edit, files, pin }) => ({
    source,
    diff: ranges + edit,
    files,
    pin,
    path: 'none',
    dir: '.',
    headOnly: true,
  })),

  ...['none', 'two/package-lock.json'].map((path) => ({
    source: 'range-only sibling in a shared relocated lock',
    dir: '.',
    diff: [
      header('two/package.json') + '+  "pear": "^1.2.0"',
      header('locks/pnpm-lock.yaml') + root.replace('   .:', '   ../one:'),
      '   ../two:\n     dependencies:\n       pear:\n-        specifier: ^1\n+        specifier: ^1.2.0\n         version: 1.5.0',
    ].join('\n'),
    files: {
      'locks/pnpm-lock.yaml':
        lock.replace('  .:', '  ../one:').replace('apps/site', '../two') +
        '\n  ../untouched:\n    dependencies:\n      pear: 1.3.0',
    },
    path,
    pin: path === 'none',
  })),
  ...['none', 'pnpm-lock.yaml', 'npm-shrinkwrap.json'].map((path) => ({
    source: 'root importer with a relocated lock',
    dir: '.',
    diff: header('locks/pnpm-lock.yaml') + root.replace('   .:', '   ..:'),
    files: { 'locks/pnpm-lock.yaml': lock.replace('  .:', '  ..:') },
    path,
    pin: path === 'none',
  })),
  ...[
    { source: 'manifest with its own lock', diff: manifest(''), path: 'none', pin: true },
    { source: 'local lock only', diff: localChange, path: 'none', pin: true },
    {
      source: 'parent changed first',
      diff: parentChange + '\n' + localChange,
      path: 'pnpm-lock.yaml',
      bothChanged: true,
      pin: false,
    },
    {
      source: 'child changed first',
      diff: localChange + '\n' + parentChange,
      path: 'pnpm-lock.yaml',
      bothChanged: true,
      pin: false,
    },
  ].map((input) => ({ ...input, dir: '.', files: localFiles })),
]

it.each(cases)('checks $source under $dir with extra lock $path', async (row) => {
  const { diff, files, path, pin } = row
  const clean: Record<string, string> = files
  const locks = { ...clean }
  if (path !== 'none') locks[path] = path.endsWith('pnpm-lock.yaml') ? lock : '{}'
  if (path === 'two/package-lock.json')
    locks[path] = npmLock.replaceAll('apps/site/', '').replace('apps/site', '')
  const [head] = await findRelated([fruit], diff, { readHead: async (file) => locks[file] })
  expect(head?.packages).toEqual(['pear'])
  expect(head?.pin?.tags).toEqual(pin ? ['pear@1.5.0', 'v1.5.0'] : undefined)

  // Two changed locks already prevent a head pin, so there is no base lookup.
  if ('bothChanged' in row || 'headOnly' in row) return
  const [base] = await findRelated([fruit], diff, {
    readHead: async (file) => clean[file],
    readBase: async (file) => locks[file]?.replaceAll('1.5.0', '1.2.0'),
  })
  expect(base?.pin?.tags).toEqual(['pear@1.5.0', 'v1.5.0'])
  expect(base?.pin?.baseTags).toEqual(pin ? ['pear@1.2.0', 'v1.2.0'] : undefined)
})
