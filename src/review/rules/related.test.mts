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
    const related = await findRelated([...bad, ...many], diff, 'self')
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
  const hits = await findRelated([candidate('fruit', { 'package.json': pkg('plum') })], diff)
  expect(hits[0]?.tags).toEqual(['plum@2.1.3', 'v2.1.3'])
})
