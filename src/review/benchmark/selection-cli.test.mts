import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { candidatesFor } from '../models.mts'
import type { SelectionInput } from '../run/select-skills.mts'
import type { SkillChoice } from '../run/types.mts'
import { runReviewSelectionBenchCli, type SelectionBenchDeps } from './selection-cli.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

const caseJson = (id: string, expectedSkills?: unknown) => ({
  id,
  repo: 'acme/widgets',
  pr: 1,
  title: id,
  baseSha: SHA_A,
  headSha: SHA_B,
  kind: 'negative',
  expected: [],
  ...(expectedSkills === undefined ? {} : { expectedSkills }),
})

const CASES = [
  caseJson('s1', ['ratchet-workflows:one']),
  caseJson('s2', [['ratchet-workflows:one', 'ratchet-workflows:two'], 'ratchet-workflows:three']),
  caseJson('plain'),
]

const PLUGINS = JSON.stringify([
  {
    id: 'ratchet-workflows@m',
    version: '1',
    enabled: true,
    scope: 'user',
    installPath: '/p/skills',
  },
  { id: 'other@m', version: '1', enabled: true, scope: 'user', installPath: '/p/other' },
])

const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-x\n+y\n'
const BASE = ['--cases', 'cases.json', '--out', 'o']

const choice = (selected: string[], extra: Partial<SkillChoice> = {}): SkillChoice => ({
  selected,
  available: 3,
  usage: null,
  ...extra,
})

function harness(answer: (id: string, attempt: number) => SkillChoice) {
  const store = new Map<string, string>([
    ['cases.json', JSON.stringify(CASES)],
    ['more.json', JSON.stringify([caseJson('s3', ['ratchet-workflows:one'])])],
    ['dupes.json', JSON.stringify([caseJson('s1', ['ratchet-workflows:one'])])],
  ])
  const logs: string[] = []
  const prepared: unknown[][] = []
  const selected: unknown[] = []
  const seen = new Map<string, number>()
  const deps: SelectionBenchDeps = {
    exec: async (command, args) => {
      if (command === 'claude' && args[0] === 'plugin') return PLUGINS
      throw new Error(`unexpected ${command}`)
    },
    readFile: (path) => {
      const text = store.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item, cache, work) => {
      prepared.push([item.id, cache, work])
      store.set(`/snap/${item.id}/.review/pr.md`, `# Title of ${item.id}\n\nbody`)
      return { dir: `/snap/${item.id}`, diff: DIFF, body: '' }
    },
    skills: (installs) =>
      installs.flatMap((install) =>
        (install.name === 'ratchet-workflows' ? ['one', 'two', 'three'] : ['one']).map((name) => ({
          name: `${install.name}:${name}`,
          description: '',
        })),
      ),
    targets: async () => [],
    select: async (input) => {
      selected.push(input)
      const id = input.title.replace('Title of ', '')
      const attempt = (seen.get(id) ?? 0) + 1
      seen.set(id, attempt)
      return answer(id, attempt)
    },
  }
  return { deps, store, logs, prepared, selected }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runReviewSelectionBenchCli', () => {
  it('validates arguments', async () => {
    const { deps } = harness(() => choice([]))
    await expect(runReviewSelectionBenchCli(['--out', 'o'], deps)).rejects.toThrow(
      'bench-selection needs --cases and --out.',
    )
    await expect(runReviewSelectionBenchCli(['--cases', 'cases.json'], deps)).rejects.toThrow(
      'bench-selection needs --cases and --out.',
    )
    await expect(runReviewSelectionBenchCli([...BASE, '--attempts', '0'], deps)).rejects.toThrow(
      '--attempts must be a positive integer.',
    )
    await expect(runReviewSelectionBenchCli([...BASE, '--jobs', 'x'], deps)).rejects.toThrow(
      '--jobs must be a positive integer.',
    )
    await expect(runReviewSelectionBenchCli([...BASE, '--case', 'plain'], deps)).rejects.toThrow(
      'no cases with expectedSkills',
    )
    await expect(
      runReviewSelectionBenchCli(
        ['--cases', 'cases.json', '--cases', 'dupes.json', '--out', 'o'],
        deps,
      ),
    ).rejects.toThrow('unique')
  })

  it('selects per attempt for cases with expectedSkills and scores each', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness((id, attempt) =>
      id === 's1'
        ? choice(attempt === 1 ? ['ratchet-workflows:one'] : ['ratchet-workflows:two'])
        : choice(['ratchet-workflows:two', 'ratchet-workflows:three']),
    )
    const args = ['--cases', 'cases.json', '--cases', 'more.json', '--out', 'o', '--attempts', '2']
    await expect(runReviewSelectionBenchCli([...args, '--jobs', '1'], h.deps)).resolves.toBe(0)
    expect(h.prepared.map(([id]) => id)).toEqual(['s1', 's2', 's3'])
    expect(h.prepared[0]).toEqual(['s1', 'o/cache', 'o/work'])
    expect(h.selected).toHaveLength(6)
    expect(h.selected[0]).toMatchObject({
      title: 'Title of s1',
      cwd: '/snap/s1',
      skills: [
        { name: 'ratchet-workflows:one', description: '' },
        { name: 'ratchet-workflows:two', description: '' },
        { name: 'ratchet-workflows:three', description: '' },
        { name: 'other:one', description: '' },
      ],
      settings: { enabledPlugins: { 'ratchet-workflows@m': true, 'other@m': false } },
    })
    expect((h.selected[0] as { index: string }).index).toContain('0001.patch` +1 -1 a.ts')
    expect(JSON.parse(h.store.get('o/raw/s1/2.json') as string)).toMatchObject({
      selected: ['ratchet-workflows:two'],
    })
    expect(h.store.has('o/raw/plain/1.json')).toBe(false)
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain(
      '| s1 | ratchet-workflows:one | 1 of 2 | ratchet-workflows:one x1 | 1.0 | 0 |',
    )
    expect(markdown).toContain(
      '| s2 | ratchet-workflows:one \\| ratchet-workflows:two; ratchet-workflows:three | 2 of 2 |  | 2.0 | 0 |',
    )
    expect(markdown).toContain(
      '| ratchet-workflows:one \\| ratchet-workflows:two | 2 of 2 | 100% |',
    )
    const line = JSON.parse(String(out.mock.calls[0]?.[0])) as Record<string, unknown>
    expect(line).toMatchObject({
      summary: 'o/summary.md',
      cases: 3,
      attempts: 6,
      hits: 3,
      errors: 0,
      costUsd: null,
    })
    expect(JSON.parse(h.store.get('o/summary.json') as string)).toMatchObject({
      summary: { hits: 3 },
    })
  })

  it('stops before any snapshot or selection on a skill that is not installed', async () => {
    const h = harness(() => choice([]))
    h.store.set('stale.json', JSON.stringify([caseJson('old', ['ratchet-workflows:renamed-away'])]))
    await expect(
      runReviewSelectionBenchCli(['--cases', 'stale.json', '--out', 'o'], h.deps),
    ).rejects.toThrow('case old: expectedSkills names ratchet-workflows:renamed-away')
    expect(h.prepared).toEqual([])
    expect(h.selected).toEqual([])
  })

  it('records an errored selection and counts its usage without scoring it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const usage = {
      costUsd: 0.25,
      turns: 1,
      durationMs: 1,
      inputTokens: 5,
      outputTokens: 1,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      byModel: {},
    }
    const h = harness(() => choice([], { error: 'No skills returned.', usage }))
    await runReviewSelectionBenchCli([...BASE, '--case', 's1', '--attempts', '1'], h.deps)
    const summary = JSON.parse(h.store.get('o/summary.json') as string) as {
      summary: { attempts: number; errors: number }
      costUsd: number
    }
    expect(summary).toMatchObject({ summary: { attempts: 0, errors: 1 }, costUsd: 0.25 })
    expect(h.store.get('o/summary.md')).toContain('- s1 attempt 1: No skills returned.')
  })

  it('marks the selection cost partial when one attempt has no price', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const usage = {
      costUsd: 0.25,
      turns: 1,
      durationMs: 1,
      inputTokens: 5,
      outputTokens: 1,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      byModel: {},
    }
    let calls = 0
    const h = harness(() =>
      choice([], {
        error: 'No skills returned.',
        usage: ++calls === 1 ? usage : { ...usage, costUsd: null },
      }),
    )
    await runReviewSelectionBenchCli([...BASE, '--case', 's1', '--attempts', '2'], h.deps)
    expect(JSON.parse(h.store.get('o/summary.json') as string)).toMatchObject({
      costUsd: 0.25,
      partialCost: true,
    })
    expect(h.store.get('o/summary.md')).toContain('$0.25 (partial)')
    expect(write.mock.calls.join()).toContain('"partialCost":true')
  })

  it('rescoring with --score-only makes no model calls and flags attempts never run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => choice([]))
    h.store.set('o/raw/s1/1.json', JSON.stringify(choice(['ratchet-workflows:one'])))
    await runReviewSelectionBenchCli([...BASE, '--case', 's1', '--score-only'], h.deps)
    expect(h.prepared).toEqual([])
    expect(h.selected).toEqual([])
    const summary = JSON.parse(h.store.get('o/summary.json') as string) as {
      summary: { hits: number; notRun: number }
    }
    expect(summary.summary).toMatchObject({ hits: 1, notRun: 2 })
  })

  it('reports unwanted selections in the files and the final line only when a case has them', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => choice(['ratchet-workflows:one', 'ratchet-workflows:two']))
    h.store.set(
      'cases.json',
      JSON.stringify([
        { ...caseJson('s1', ['ratchet-workflows:one']), unwantedSkills: ['ratchet-workflows:two'] },
        caseJson('s4', ['ratchet-workflows:one']),
      ]),
    )
    await runReviewSelectionBenchCli([...BASE, '--attempts', '2'], h.deps)
    const line = JSON.parse(String(out.mock.calls[0]?.[0])) as Record<string, unknown>
    expect(line.unwanted).toMatchObject({ cases: 1, attempts: 2, attemptsWithUnwanted: 2 })
    expect(h.store.get('o/summary.md')).toContain('| ratchet-workflows:two | 2 of 2 | 100% |')
    expect(JSON.parse(h.store.get('o/summary.json') as string)).toMatchObject({
      summary: { unwanted: { selections: 2 } },
      scores: [{ unwanted: ['ratchet-workflows:two'] }, {}],
    })
    out.mockClear()
    const plain = harness(() => choice(['ratchet-workflows:one']))
    await runReviewSelectionBenchCli([...BASE, '--case', 's1', '--attempts', '1'], plain.deps)
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).not.toHaveProperty('unwanted')
  })

  it('runs the select step on Sonnet unless --model names another', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => choice(['ratchet-workflows:one']))
    const args = [...BASE, '--case', 's1', '--attempts', '1']
    await runReviewSelectionBenchCli(args, h.deps)
    await runReviewSelectionBenchCli([...args, '--model', 'haiku'], h.deps)
    const select = (index: number) =>
      candidatesFor((h.selected[index] as SelectionInput).models!.plan, ['select'], 'small')
    expect(select(0)).toEqual([{ harness: 'claude', model: 'sonnet' }])
    expect(select(1)).toEqual([{ harness: 'claude', model: 'haiku' }])
  })

  it('reuses the cache directory from --cache', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => choice(['ratchet-workflows:one']))
    await runReviewSelectionBenchCli(
      [...BASE, '--case', 's1', '--attempts', '1', '--cache', 'shared'],
      h.deps,
    )
    expect(h.prepared[0]).toEqual(['s1', 'shared', 'o/work'])
  })

  it('reads and writes the real filesystem by default', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const dir = mkdtempSync(join(tmpdir(), 'bench-selection-'))
    try {
      const cases = join(dir, 'cases.json')
      writeFileSync(cases, JSON.stringify([caseJson('s1', ['ratchet-workflows:one'])]))
      const out = join(dir, 'nested', 'out')
      mkdirSync(join(out, 'raw', 's1'), { recursive: true })
      writeFileSync(
        join(out, 'raw', 's1', '1.json'),
        JSON.stringify(choice(['ratchet-workflows:one'])),
      )
      await expect(
        runReviewSelectionBenchCli([
          '--cases',
          cases,
          '--out',
          out,
          '--score-only',
          '--attempts',
          '1',
        ]),
      ).resolves.toBe(0)
      expect(readFileSync(join(out, 'summary.md'), 'utf8')).toContain('1 of 1 (100%)')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('offers targets and scores expectedTargets and unwantedTargets cases', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness((id) =>
      id === 't1'
        ? choice([], {
            targets: [
              'ratchet-backend:postgres-locking:unneeded-concurrency-guard',
              'ratchet-code:lint-rule-authoring:a',
            ],
          })
        : choice([], { targets: [] }),
    )
    h.deps.targets = async () => [
      {
        name: 'ratchet-backend:postgres-locking:unneeded-concurrency-guard',
        when: 'Adds a lock.',
        point: 'Body never sent.',
      },
      {
        name: 'ratchet-code:lint-rule-authoring:a',
        when: 'Changes a rule.',
        point: 'Never sent.',
        source: 'ratchet-code:lint-rule-authoring (a.md)',
      },
    ]
    h.store.set(
      'target-cases.json',
      JSON.stringify([
        {
          ...caseJson('t1'),
          expectedTargets: [
            'ratchet-backend:postgres-locking:unneeded-concurrency-guard',
            'ratchet-code:lint-rule-authoring:a',
          ],
        },
        {
          ...caseJson('t2'),
          unwantedTargets: ['ratchet-backend:postgres-locking:unneeded-concurrency-guard'],
        },
      ]),
    )
    await expect(
      runReviewSelectionBenchCli(
        ['--cases', 'target-cases.json', '--out', 'o', '--attempts', '1', '--jobs', '1'],
        h.deps,
      ),
    ).resolves.toBe(0)
    expect(h.selected[0]).toMatchObject({
      targets: [
        {
          name: 'ratchet-backend:postgres-locking:unneeded-concurrency-guard',
          when: 'Adds a lock.',
        },
        { name: 'ratchet-code:lint-rule-authoring:a', when: 'Changes a rule.' },
      ],
    })
    expect(JSON.stringify(h.selected[0])).not.toContain('Body never sent.')
    const line = JSON.parse(String(out.mock.calls[0]?.[0])) as { targets: unknown }
    expect(line.targets).toEqual({
      cases: 2,
      attempts: 2,
      hits: 2,
      hitRate: 1,
      attemptsWithUnwanted: 0,
      unwantedSelections: 0,
    })
    expect(h.store.get('o/summary.md')).toContain('## Target selection per case')
  })
})

describe('runReviewSelectionBenchCli --rules-dir', () => {
  const rulesDir = join(import.meta.dirname, 'fixtures', 'rules-dir')

  it('selects from the override skills, turns the installed plugins off and labels the run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => choice(['ratchet-code:one']))
    h.store.set('cases.json', JSON.stringify([caseJson('s1', ['ratchet-code:one'])]))
    await runReviewSelectionBenchCli(
      [...BASE, '--case', 's1', '--attempts', '1', '--rules-dir', rulesDir],
      h.deps,
    )
    expect(h.selected[0]).toMatchObject({
      skills: [{ name: 'ratchet-code:one', description: '' }],
      settings: { enabledPlugins: { 'ratchet-workflows@m': false, 'other@m': false } },
    })
    expect(JSON.parse(h.store.get('o/raw/s1/1.json') as string)).toMatchObject({ rulesDir })
    expect(h.store.get('o/summary.md')).toContain(`the rule skills came from ${rulesDir}`)
    expect(JSON.parse(h.store.get('o/summary.json') as string)).toMatchObject({
      rulesDir,
      override: true,
    })
  })

  it('refuses --record, and never records the saved results of an override run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => choice(['ratchet-code:one']))
    h.store.set('cases.json', JSON.stringify([caseJson('s1', ['ratchet-code:one'])]))
    await expect(
      runReviewSelectionBenchCli([...BASE, '--rules-dir', rulesDir, '--record', 'r.json'], h.deps),
    ).rejects.toThrow('cannot be combined with --record')
    await runReviewSelectionBenchCli(
      [...BASE, '--case', 's1', '--attempts', '1', '--rules-dir', rulesDir],
      h.deps,
    )
    await runReviewSelectionBenchCli(
      [...BASE, '--case', 's1', '--attempts', '1', '--score-only', '--record', 'r.json'],
      h.deps,
    )
    expect(h.logs.some((line) => line.includes('an experiment (rules-dir)'))).toBe(true)
    expect(h.store.has('r.json')).toBe(false)
  })
})
