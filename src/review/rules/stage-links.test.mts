import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { parseRepoConfig, type RepoConfigs } from './config.mts'
import { input, reader, skill } from './stage-fixture.mts'
import { stageRuleSources, type StageInput } from './stage.mts'

function configs(files: Record<string, unknown>): RepoConfigs {
  const byRepo = new Map(
    Object.entries(files).map(([repo, config]) => [
      repo,
      parseRepoConfig(JSON.stringify(config), `${repo}.json`),
    ]),
  )
  return { byRepo, byOwner: new Map(), problems: [] }
}

let out: string
beforeEach(() => {
  out = mkdtempSync(join(tmpdir(), 'stage-'))
})
afterEach(() => rmSync(out, { recursive: true, force: true }))

const read = (path: string) => readFileSync(join(out, path), 'utf8')

describe('stageRuleSources', () => {
  it('copies a dependency tree for fixtures and points the code hint at it', async () => {
    const base = input()
    const [lib] = base.related as [StageInput['related'][number]]
    const result = await stageRuleSources(out, {
      ...base,
      related: [{ ...lib, stageCode: true }],
    })
    expect(read('rules/deps/lib/src/index.ts')).toBe('export {}')
    expect(read('rules/INDEX.md')).toContain('Code: deps/lib/\n')
    expect(result.written).toContain('rules/deps/lib/package.json')
  })

  it('lists a uses-only dependency, truncates long descriptions, and notes unreadable sources', async () => {
    const long = 'd'.repeat(300)
    const result = await stageRuleSources(out, {
      changedPaths: ['.github/workflows/ci.yml', 'a.js'],
      diff: 'diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml\n+ - uses: acme/act@v1\ndiff --git a/a.js b/a.js\n+import "long"\n',
      repo: { reader: reader({}, true), refLabel: 'base' },
      related: [
        { name: 'act', reader: reader({}, true), refLabel: 'r', codeHint: 'h', stageCode: false },
        {
          name: 'long',
          reader: reader({
            'package.json': '{"name":"long"}',
            'skills/t/SKILL.md': skill('t', long),
          }),
          refLabel: 'r',
          codeHint: 'h',
          stageCode: false,
        },
      ],
      missing: [],
    })
    expect(result.missing).toEqual([
      'This repository: could not list files at mem',
      'act: could not list files at mem',
    ])
    const index = read('rules/INDEX.md')
    expect(index).toContain('### act: used in .github/workflows/ci.yml (r)')
    expect(index).toContain(`${'d'.repeat(197)}...`)
    expect(index).not.toContain('d'.repeat(198))
  })

  it('stages declared dependencies ahead of imported ones and consumers under their own heading', async () => {
    const base = input()
    const [lib] = base.related as [StageInput['related'][number]]
    const linked = (name: string, files: Record<string, string>) => ({
      name,
      repo: `acme/${name}`,
      refLabel: 'ref',
      codeHint: `clone /c/${name}`,
      stageCode: false,
      reader: reader(files),
    })
    const many = ['a', 'b', 'c', 'd', 'e'].map((name) => linked(name, {}))
    const result = await stageRuleSources(out, {
      ...base,
      repoId: 'acme/app',
      configs: configs({
        'acme/app': { consumes: [...many.map(({ repo }) => ({ repo })), { repo: 'acme/gone' }] },
        'acme/web': { consumes: [{ repo: 'acme/app', via: 'HTTP API' }] },
      }),
      related: [
        lib,
        ...many,
        linked('web', {
          'AGENTS.md': 'web rules',
          'src/client.ts': 'code',
        }),
      ],
    })
    // Five declared dependencies leave no room for the imported one.
    expect(result.related).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(result.consumers).toEqual(['web'])
    expect(result.missing).toEqual([
      'acme/gone: configured as consumed, but no clone of it was found',
    ])
    expect(result.written).toContain('rules/consumers/web/AGENTS.md')
    expect(result.written).not.toContain('rules/consumers/web/src/client.ts')
    const index = read('rules/INDEX.md')
    expect(index).toContain('## Dependencies\n\n### a: consumed (ref)\nCode: clone /c/a\n')
    expect(index).toContain(
      [
        '## Consumers',
        '',
        'These repositories are configured as depending on what this change touches. Check their code for breakage; their rules explain their code and do not govern this diff.',
        '',
        '### web: consumes this repository via HTTP API; this change touches src/a.test.ts (ref)',
        'Code: clone /c/web',
        'Instructions:',
        '- consumers/web/AGENTS.md',
        '',
        '## Missing',
      ].join('\n'),
    )
  })

  it('stages consumers from the repository name alone, without a tree', async () => {
    const result = await stageRuleSources(out, {
      changedPaths: ['src/routes/a.ts'],
      diff: '',
      repoId: 'acme/app',
      configs: configs({ 'acme/web': { consumes: [{ repo: 'acme/app' }] } }),
      related: [
        {
          name: 'web',
          refLabel: 'ref',
          codeHint: 'clone /c/web',
          stageCode: false,
          reader: reader({}),
        },
      ],
      missing: [],
    })
    expect(result.consumers).toEqual(['web'])
    expect(read('rules/INDEX.md')).toContain(
      '### web: consumes this repository; this change touches src/routes/a.ts (ref)',
    )
  })
})
