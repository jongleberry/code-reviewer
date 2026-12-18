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
    expected: [
      { pillar: 'rules', severity: 'high', path: 'a.ts', lines: null, claim: 'c' },
      { pillar: 'history', severity: 'high', path: 'a.ts', lines: null, claim: 'c' },
    ],
  },
]
const SKILLS = ['no-mistakes-rules:ts', 'ratchet-code:ts-authoring', 'ratchet-code:tests']
const BASE = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts', '--select']

type Setup = { selected?: string[]; groups?: unknown; failGrouping?: boolean; found?: boolean }

function setup({ selected = SKILLS, groups, failGrouping, found }: Setup = {}) {
  const files = new Map([
    ['cases.json', JSON.stringify(CASES)],
    ['prompts/_run.md', SHIPPED_RUN_MD],
    ['prompts/rules.md', 'RULES'],
    ['prompts/history.md', 'HISTORY PILLAR MARKER'],
    ['/snap/p1/.review/pr.md', '# T'],
  ])
  const prompts: string[] = []
  const tools: string[] = []
  const logs: string[] = []
  const calls: string[] = []
  const deps: PillarBenchDeps = {
    exec: async (command, args) => {
      if (command === 'claude' && args[0] !== 'plugin') calls.push(args[1] as string)
      if (args[0] === 'plugin') return '[]'
      const prompt = args[1] as string
      if (prompt.includes('Split these rule skills')) {
        if (failGrouping === true) throw new Error('down')
        return JSON.stringify({ structured_output: { groups }, total_cost_usd: 0.25 })
      }
      prompts.push(prompt)
      tools.push(args[args.indexOf('--tools') + 1] as string)
      return JSON.stringify({
        structured_output: {
          findings: found
            ? [{ severity: 'high', title: 'T', body: 'B', path: 'a.ts', line: 1 }]
            : [],
        },
        total_cost_usd: 1,
      })
    },
    readFile: (path) => files.get(path) as string,
    writeFile: (path, text) => void files.set(path, text),
    exists: (path) => files.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    cwd: () => '/work',
    selection: {
      skills: () => selected.map((name) => ({ name, description: 'd' })),
      select: async () => ({ selected, available: selected.length, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  return { deps, prompts, files, logs, tools, calls }
}

const rulesPrompts = (prompts: string[]) => prompts.filter((prompt) => prompt.includes('RULES'))
const loaded = (prompt: string) => SKILLS.filter((name) => prompt.includes(name))
const summaryOf = (files: Map<string, string>) =>
  JSON.parse(files.get('out/summary.json') as string)[0].summary

afterEach(() => vi.restoreAllMocks())

describe('bench --select --rules-groups', () => {
  it('source runs every skill, then none, and merges one labeled result', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, prompts, files } = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'source'], deps)
    expect(rulesPrompts(prompts).map(loaded)).toEqual([SKILLS, []])
    const raw = JSON.parse(files.get('out/raw/rules/p1.json') as string)
    expect(raw).toMatchObject({ rulesGroups: 'source', groups: [SKILLS, []], selected: SKILLS })
    expect(raw.usage.costUsd).toBe(2)
    const summary = summaryOf(files)
    expect(summary).toMatchObject({ rulesGroups: 'source', groups: { p1: [SKILLS, []] } })
    expect(files.get('out/summary.md')).toContain('Rules pass split by source')
  })

  it('source gives the repository-only group no Skill tool and keeps it for the skill group', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, prompts, tools } = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'source'], deps)
    const ran = prompts.flatMap((prompt, index) =>
      prompt.includes('RULES') ? [tools[index] as string] : [],
    )
    expect(ran[0]).toContain('Skill')
    expect(ran[1]).not.toContain('Skill')
  })

  it('keeps the Skill tool for a single run with no selected skill', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, tools } = setup({ selected: [] })
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'source'], deps)
    expect(tools).toHaveLength(1)
    expect(tools[0]).toContain('Skill')
  })

  it('refuses --score-only with a mode that differs from the saved results', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps } = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'plugin'], deps)
    await expect(
      runReviewBenchCli(
        [...BASE, '--pillar', 'rules', '--score-only', '--rules-groups', 'skill'],
        deps,
      ),
    ).rejects.toThrow('with --rules-groups plugin')
  })

  it('refuses a mismatched mode before any judge call', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, calls } = setup({ found: true })
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'plugin'], deps)
    const before = calls.length
    await expect(
      runReviewBenchCli(
        [
          ...BASE,
          '--pillar',
          'rules',
          '--score-only',
          '--judge',
          'opus',
          '--rules-groups',
          'skill',
        ],
        deps,
      ),
    ).rejects.toThrow('with --rules-groups plugin')
    expect(calls.length).toBe(before)
    // Judging the saved findings would have made a call.
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--score-only', '--judge', 'opus'], deps)
    expect(calls.length).toBeGreaterThan(before)
  })

  it('plugin runs one pass per plugin and skill one per skill', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const plugin = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'plugin'], plugin.deps)
    expect(rulesPrompts(plugin.prompts).map(loaded)).toEqual([SKILLS.slice(0, 1), SKILLS.slice(1)])
    const skill = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'skill'], skill.deps)
    expect(rulesPrompts(skill.prompts)).toHaveLength(3)
  })

  it('haiku runs the model-chosen groups and adds the grouping cost', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const groups = [[SKILLS[0], SKILLS[1]], [SKILLS[2]]]
    const { deps, prompts, files } = setup({ groups })
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'haiku'], deps)
    expect(rulesPrompts(prompts).map(loaded)).toEqual(groups)
    const raw = JSON.parse(files.get('out/raw/rules/p1.json') as string)
    expect(raw.usage.costUsd).toBe(2.25)
  })

  it('haiku runs one group when the grouping is invalid or fails', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const invalid = setup({ groups: [['nope']] })
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'haiku'], invalid.deps)
    expect(rulesPrompts(invalid.prompts).map(loaded)).toEqual([SKILLS])
    const failed = setup({ failGrouping: true })
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'haiku'], failed.deps)
    expect(rulesPrompts(failed.prompts).map(loaded)).toEqual([SKILLS])
  })

  it('is one run for one selected skill and leaves other pillars unsplit', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, prompts, files } = setup({ selected: [SKILLS[0] as string] })
    await runReviewBenchCli([...BASE, '--rules-groups', 'skill'], deps)
    expect(rulesPrompts(prompts)).toHaveLength(1)
    expect(prompts.filter((prompt) => prompt.includes('HISTORY PILLAR MARKER'))).toHaveLength(1)
    expect(files.get('out/raw/history/p1.json')).not.toContain('rulesGroups')
    expect(
      JSON.parse(files.get('out/summary.json') as string)[1].summary.rulesGroups,
    ).toBeUndefined()
  })

  it('records the groups of a failed run and keeps the label on --score-only', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, files } = setup()
    const failing: PillarBenchDeps = {
      ...deps,
      exec: async (_command, args) =>
        args[0] === 'plugin' ? '[]' : Promise.reject(new Error('down')),
    }
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'plugin'], failing)
    const raw = JSON.parse(files.get('out/raw/rules/p1.json') as string)
    expect(raw).toMatchObject({ rulesGroups: 'plugin' })
    expect(raw.error).toBeDefined()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--score-only'], deps)
    expect(files.get('out/summary.md')).toContain('Rules pass split by plugin')
  })

  it('is skipped by --record as an experiment', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, logs } = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules', '--rules-groups', 'skill'], deps)
    await runReviewBenchCli(
      [...BASE, '--pillar', 'rules', '--score-only', '--record', 'results.json'],
      deps,
    )
    expect(logs.some((line) => line.includes('skipped rules, an experiment (rules-groups'))).toBe(
      true,
    )
  })

  it('leaves a normal run without the label', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const { deps, files } = setup()
    await runReviewBenchCli([...BASE, '--pillar', 'rules'], deps)
    expect(files.get('out/raw/rules/p1.json')).not.toContain('rulesGroups')
    expect(files.get('out/summary.md')).not.toContain('Rules pass split')
  })

  it('is a usage error without --select or with --no-rules', async () => {
    const { deps } = setup()
    const common = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']
    await expect(runReviewBenchCli([...common, '--rules-groups', 'skill'], deps)).rejects.toThrow(
      'needs --select',
    )
    await expect(
      runReviewBenchCli([...BASE, '--no-rules', '--rules-groups', 'skill'], deps),
    ).rejects.toThrow('--no-rules')
  })
})
