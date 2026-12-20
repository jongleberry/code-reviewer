import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'

const CASES = [
  {
    id: 'p1',
    repo: 'acme/widgets',
    pr: 1,
    title: 'p1',
    baseSha: 'a'.repeat(40),
    headSha: 'b'.repeat(40),
    kind: 'positive',
    reason: '',
    expected: [{ pillar: 'rules', severity: 'high', path: 'a.ts', lines: null, claim: 'c' }],
    expectedSkills: ['skills:one'],
  },
]
const BASE = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']

/** `listing` is what `claude plugin list --json` prints; `{}` is an unavailable listing, `[]` a successful empty one. */
function harness(listing = '{}', cases: readonly object[] = CASES) {
  const files = new Map([
    ['cases.json', JSON.stringify(cases)],
    ['prompts/_run.md', SHIPPED_RUN_MD],
    ['prompts/rules.md', 'R'],
    ['prompts/history.md', 'S'],
    ['/snap/p1/.review/pr.md', '# T'],
  ])
  const calls: string[][] = []
  const deps: PillarBenchDeps = {
    exec: async (_command, args) => {
      if (args[0] === 'plugin') return listing
      calls.push(args)
      return JSON.stringify({ structured_output: { findings: [] } })
    },
    readFile: (path) => files.get(path) as string,
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: () => {},
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    cwd: () => '/work',
    selection: {
      skills: () => [{ name: 'skills:one', description: 'One.' }],
      select: async () => ({ selected: ['skills:one'], available: 1, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, files, calls }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('runReviewBenchCli --loads-only', () => {
  it('runs a pillar the case does not expect, with no judge, and reports loads', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    await runReviewBenchCli([...BASE, '--pillar', 'history', '--loads-only'], h.deps)
    expect(h.calls).toHaveLength(1)
    expect(h.files.has('out/raw/history/p1.json')).toBe(true)
    const saved = JSON.parse(h.files.get('out/summary.json') as string)[0]
    expect(saved).toMatchObject({ mode: 'loads-only', pillar: 'history', runs: 1 })
    expect(saved.expectations[0].missing).toEqual(['skills:one'])
    expect(String(stdout.mock.calls[0]?.[0])).toContain('Loads only')
  })

  it('works with --select', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const { expectedSkills: _skills, ...unnamed } = CASES[0]!
    const h = harness('[]', [unnamed])
    await runReviewBenchCli([...BASE, '--pillar', 'history', '--loads-only', '--select'], h.deps)
    expect(h.calls).toHaveLength(1)
    expect(JSON.parse(h.files.get('out/raw/history/p1.json') as string).selected).toEqual([
      'skills:one',
    ])
  })

  it('leaves a run unchanged when the case expects the pillar, and runs nothing otherwise without the flag', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const plain = harness()
    await runReviewBenchCli([...BASE, '--pillar', 'rules'], plain.deps)
    const only = harness()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--loads-only'], only.deps)
    expect(plain.calls).toHaveLength(1)
    expect(only.calls).toEqual(plain.calls)
    expect(JSON.parse(only.files.get('out/raw/rules/p1.json') as string)).toEqual({
      ...JSON.parse(plain.files.get('out/raw/rules/p1.json') as string),
      loadsOnly: true,
    })
    expect(JSON.parse(plain.files.get('out/summary.json') as string)[0].summary).toHaveProperty(
      'recall',
    )
    const none = harness()
    await runReviewBenchCli([...BASE, '--pillar', 'history'], none.deps)
    expect(none.calls).toHaveLength(0)
  })

  it('rejects options that need a judge, a control or a pillar choice', async () => {
    const { deps } = harness()
    await expect(runReviewBenchCli([...BASE, '--loads-only'], deps)).rejects.toThrow('--pillar')
    for (const extra of [['--judge', 'opus'], ['--baseline', 'x'], ['--no-rules']])
      await expect(
        runReviewBenchCli([...BASE, '--pillar', 'rules', '--loads-only', ...extra], deps),
      ).rejects.toThrow(extra[0] as string)
  })
})

describe('runReviewBenchCli --rules-dir', () => {
  const rulesDir = join(import.meta.dirname, 'fixtures', 'rules-dir')
  const OVERRIDE_CASES = [{ ...CASES[0], expectedSkills: ['ratchet-code:demo'] }]
  const pluginDir = join(rulesDir, 'plugins', 'ratchet-code')

  it('loads the override plugins in the pillar run and labels the result and summary', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness('[]', OVERRIDE_CASES)
    await runReviewBenchCli(
      [...BASE, '--pillar', 'history', '--loads-only', '--rules-dir', rulesDir],
      h.deps,
    )
    const args = h.calls[0] as string[]
    expect(args.slice(args.indexOf('--plugin-dir'))).toEqual(['--plugin-dir', pluginDir])
    const settings = JSON.parse(args[args.indexOf('--settings') + 1] as string)
    expect(settings.enabledPlugins).toEqual({})
    expect(JSON.parse(h.files.get('out/raw/history/p1.json') as string)).toMatchObject({
      rulesDir,
      plugins: [`ratchet-code override ${pluginDir}`],
    })
    expect(String(stdout.mock.calls[0]?.[0])).toContain(`the rule skills came from ${rulesDir}`)
    expect(JSON.parse(h.files.get('out/summary.json') as string)[0]).toMatchObject({
      rulesDir,
      override: true,
    })
  })

  it('refuses --record and another harness', async () => {
    const h = harness()
    await expect(
      runReviewBenchCli([...BASE, '--rules-dir', rulesDir, '--record', 'r.json'], h.deps),
    ).rejects.toThrow('cannot be combined with --record')
    await expect(
      runReviewBenchCli([...BASE, '--rules-dir', rulesDir, '--harness', 'codex'], h.deps),
    ).rejects.toThrow('needs --harness claude')
  })

  it('never records the saved results of an override run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness('[]', OVERRIDE_CASES)
    const logs: string[] = []
    h.deps.log = (line) => void logs.push(line)
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-dir', rulesDir], h.deps)
    await runReviewBenchCli(
      [...BASE, '--pillar', 'rules', '--score-only', '--record', 'r.json'],
      h.deps,
    )
    expect(logs.some((line) => line.includes('an experiment (rules-dir)'))).toBe(true)
  })

  it('refuses to score saved results from different rule sources', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness()
    const second = { ...CASES[0], id: 'p2' }
    h.files.set('cases.json', JSON.stringify([CASES[0], second]))
    h.files.set('out/raw/history/p1.json', JSON.stringify({ skills: [], rulesDir }))
    h.files.set('out/raw/history/p2.json', JSON.stringify({ skills: [] }))
    await expect(
      runReviewBenchCli([...BASE, '--pillar', 'history', '--loads-only', '--score-only'], h.deps),
    ).rejects.toThrow('different rule sources')
  })
})
