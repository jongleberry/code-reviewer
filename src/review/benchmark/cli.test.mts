import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { ExecError } from './exec.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

function caseJson(id: string, kind: 'positive' | 'negative', pillar = 'security') {
  return {
    id,
    repo: 'acme/widgets',
    pr: 1,
    title: id,
    baseSha: SHA_A,
    headSha: SHA_B,
    kind,
    reason: '',
    expected:
      kind === 'positive'
        ? [{ pillar, severity: 'high', path: 'src/a.ts', lines: [5, 6], claim: 'c' }]
        : [],
  }
}

const CASES = [caseJson('p1', 'positive'), caseJson('n1', 'negative')]

const claudeOutput = (findings: unknown[]) => JSON.stringify({ structured_output: { findings } })

const PLUGINS = JSON.stringify([{ id: 'rules@m', version: '1.2.3', enabled: true }])

const HIT = claudeOutput([{ severity: 'high', title: 'T', body: 'B', path: 'src/a.ts', line: 5 }])

type Harness = {
  deps: PillarBenchDeps
  staged: string[]
  files: Map<string, string>
  logs: string[]
  execCalls: Array<{ command: string; args: string[]; cwd?: string | undefined }>
  prepared: string[]
}

function harness(
  files: Record<string, string>,
  exec: (cwd: string | undefined) => Promise<string> = async () => HIT,
  plugins: () => string = () => PLUGINS,
): Harness {
  const store = new Map(Object.entries({ 'prompts/_run.md': SHIPPED_RUN_MD, ...files }))
  const logs: string[] = []
  const execCalls: Harness['execCalls'] = []
  const prepared: string[] = []
  const staged: string[] = []
  const deps: PillarBenchDeps = {
    exec: async (command, args, options) => {
      if (args[0] === 'plugin') return plugins()
      execCalls.push({ command, args, cwd: options?.cwd })
      return exec(options?.cwd)
    },
    readFile: (path) => {
      const text = store.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item) => {
      prepared.push(item.id)
      return { dir: `/snap/${item.id}`, diff: '', body: '' }
    },
    cwd: () => '/work',
    selection: {
      skills: () => [{ name: 'skills:one', description: 'One.' }],
      select: async () => ({ selected: ['skills:one'], available: 1, usage: null }),
    },
    stageRules: async (item) => {
      staged.push(item.id)
      return 'digest-1'
    },
  }
  return { deps, files: store, logs, execCalls, prepared, staged }
}

function stdoutSpy() {
  return vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
}

afterEach(() => {
  vi.restoreAllMocks()
})

const BASE = ['--cases', 'cases.json', '--out', 'out', '--prompts', 'prompts']

describe('runReviewBenchCli arguments', () => {
  it('requires --cases, --out, and --prompts unless scoring only', async () => {
    const { deps } = harness({})
    await expect(runReviewBenchCli(['--out', 'o'], deps)).rejects.toThrow(
      'bench needs --cases and --out.',
    )
    await expect(runReviewBenchCli(['--cases', 'c'], deps)).rejects.toThrow(
      'bench needs --cases and --out.',
    )
    await expect(runReviewBenchCli(['--cases', 'c', '--out', 'o'], deps)).rejects.toThrow(
      'bench needs --prompts.',
    )
  })

  it('rejects unknown flags and unknown pillars', async () => {
    const { deps } = harness({ 'cases.json': JSON.stringify(CASES) })
    await expect(runReviewBenchCli([...BASE, '--bogus'], deps)).rejects.toThrow()
    await expect(runReviewBenchCli([...BASE, '--pillar', 'nope'], deps)).rejects.toThrow(
      'Unknown pillar: nope',
    )
  })
})

describe('runReviewBenchCli runs', () => {
  it('snapshots, runs each pillar, and writes raw results and summaries', async () => {
    const out = stdoutSpy()
    const h = harness({
      'cases.json': JSON.stringify(CASES),
      'prompts/security.md': 'Security prompt',
    })
    await expect(runReviewBenchCli(BASE, h.deps)).resolves.toBe(0)
    expect(h.prepared.sort((a, b) => a.localeCompare(b))).toEqual(['n1', 'p1'])
    expect(h.logs).toContain('snapshot p1')
    expect(h.logs).toContain('run security n1')
    expect(h.execCalls.map((call) => call.cwd ?? '').sort((a, b) => a.localeCompare(b))).toEqual([
      '/snap/n1',
      '/snap/p1',
    ])
    expect(JSON.parse(h.files.get('out/raw/security/p1.json') as string).findings).toHaveLength(1)
    const summary = JSON.parse(h.files.get('out/summary.json') as string)
    expect(summary[0].summary).toMatchObject({ pillar: 'security', recall: 1, falseAlarmRate: 1 })
    const markdown = h.files.get('out/summary.md') as string
    expect(markdown).toContain('| security | 2 | 100% |')
    expect(markdown).not.toContain('Errors and skipped runs')
    expect(out).toHaveBeenCalledWith(`${markdown.trimEnd()}\n`)
    // Without --excerpts nothing records an arm, so the output and the prompt are as before.
    expect(summary[0]).not.toHaveProperty('excerpts')
    expect(summary[0]).not.toHaveProperty('skillLoads')
    expect(markdown).not.toContain('Excerpts')
    expect(h.execCalls[0]?.args[1]).not.toContain('review-context.md')
  })

  it('stages rules and records their digest', async () => {
    stdoutSpy()
    const h = harness({ 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' })
    await runReviewBenchCli(BASE, h.deps)
    expect(h.staged.sort((a, b) => a.localeCompare(b))).toEqual(['n1', 'p1'])
    expect(JSON.parse(h.files.get('out/raw/security/p1.json') as string).rules).toBe('digest-1')
  })

  it('stages nothing with --no-rules and records the digest as none', async () => {
    stdoutSpy()
    const h = harness({ 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' })
    await runReviewBenchCli([...BASE, '--no-rules'], h.deps)
    expect(h.staged).toEqual([])
    const raw = JSON.parse(h.files.get('out/raw/security/p1.json') as string)
    expect(raw.rules).toBe('none')
    expect(raw.plugins).toEqual([])
    const args = h.execCalls[0]?.args ?? []
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob,Agent')
    expect(JSON.parse(args[args.indexOf('--settings') + 1] as string)).toMatchObject({
      enabledPlugins: { 'rules@m': false },
    })
  })

  it('records the enabled plugins and gives pillars the Skill tool', async () => {
    stdoutSpy()
    const h = harness({ 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' })
    await runReviewBenchCli(BASE, h.deps)
    expect(JSON.parse(h.files.get('out/raw/security/p1.json') as string).plugins).toEqual([
      'rules@m 1.2.3',
    ])
    const args = h.execCalls[0]?.args ?? []
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob,Agent,Skill')
    expect(args[args.indexOf('--effort') + 1]).toBe('medium')
    expect(args).toContain('--strict-mcp-config')
    expect(h.staged).toEqual(['p1', 'n1'])
  })

  it('with --select records the selected skills; only the rules pillar is told to load them', async () => {
    stdoutSpy()
    const files = { 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' }
    const h = harness({ ...files, '/snap/p1/.review/pr.md': '# T', '/snap/n1/.review/pr.md': '' })
    await runReviewBenchCli([...BASE, '--select'], h.deps)
    expect(h.execCalls[0]?.args[1]).not.toContain('call the Skill tool once')
    expect(JSON.parse(h.files.get('out/raw/security/p1.json') as string).selected).toEqual([
      'skills:one',
    ])
    expect(JSON.parse(h.files.get('out/selection/p1.json') as string).available).toBe(1)
    const control = harness(files)
    await runReviewBenchCli([...BASE, '--select', '--no-rules'], control.deps)
    expect(control.execCalls[0]?.args[1]).not.toContain('call the Skill tool')
    expect(control.files.has('out/selection/p1.json')).toBe(false)
  })

  it('records unknown plugins when they cannot be listed', async () => {
    stdoutSpy()
    for (const failure of [new Error('no claude'), 'plain']) {
      const h = harness(
        { 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' },
        undefined,
        () => {
          throw failure
        },
      )
      await runReviewBenchCli(BASE, h.deps)
      expect(JSON.parse(h.files.get('out/raw/security/p1.json') as string).plugins).toEqual([
        'unknown',
      ])
      expect(h.logs).toContain(`plugins: ${failure instanceof Error ? 'no claude' : 'plain'}`)
      expect(h.execCalls[0]?.args).toContain('{"advisorModel":""}')
    }
  })

  it('sends the shared contract as the system prompt, as a review does, when present', async () => {
    stdoutSpy()
    const h = harness({
      'cases.json': JSON.stringify(CASES),
      'prompts/_contract.md': 'Shared contract\n',
      'prompts/security.md': 'Security prompt',
    })
    await runReviewBenchCli(BASE, h.deps)
    const args = h.execCalls[0]?.args ?? []
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe('Shared contract')
    expect(args[1]).toMatch(/^Security prompt/)
  })

  it('records run failures as errors and keeps going', async () => {
    stdoutSpy()
    const h = harness(
      { 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' },
      async (cwd) => {
        if (cwd === '/snap/p1') throw new Error('claude exploded')
        // eslint-disable-next-line no-throw-literal
        throw 'plain string'
      },
    )
    await runReviewBenchCli([...BASE, '--jobs', '0'], h.deps)
    expect(JSON.parse(h.files.get('out/raw/security/p1.json') as string)).toMatchObject({
      error: 'claude exploded',
      rules: 'digest-1',
      plugins: ['rules@m 1.2.3'],
    })
    expect(JSON.parse(h.files.get('out/raw/security/n1.json') as string)).toMatchObject({
      error: 'plain string',
      rules: 'digest-1',
      plugins: ['rules@m 1.2.3'],
    })
    const markdown = h.files.get('out/summary.md') as string
    expect(markdown).toContain('Errors and skipped runs:')
    expect(markdown).toContain('- security p1: claude exploded')
    expect(markdown).toContain('- security n1: plain string')
  })

  it('records the result subtype and usage of a failed claude run', async () => {
    stdoutSpy()
    const stdout = JSON.stringify({
      type: 'result',
      subtype: 'error_max_turns',
      total_cost_usd: 3,
      modelUsage: {
        opus: { inputTokens: 1000, outputTokens: 50, cacheReadInputTokens: 500, costUSD: 3 },
      },
    })
    const h = harness(
      { 'cases.json': JSON.stringify([CASES[0]]), 'prompts/security.md': 'P' },
      async () => {
        throw new ExecError('claude exited with 1', 1, stdout, null)
      },
    )
    await runReviewBenchCli(BASE, h.deps)
    const raw = JSON.parse(h.files.get('out/raw/security/p1.json') as string)
    expect(raw.error).toBe('claude exited with 1 (error_max_turns)')
    expect(raw.usage.costUsd).toBe(3)
    const markdown = h.files.get('out/summary.md') as string
    expect(markdown).toContain('| security | 1 | $3.00 | $3.00 | n/a | n/a |')
    expect(markdown).toContain('| Group | Arm | Model | Runs | Input | Cache read |')
    expect(markdown).toContain(
      '| security | with skills | opus | 1 of 1 of 1 | 1,000 / 1,000 | 500 / 500 | n/a | 50 / 50 | $3.00 / $3.00 |',
    )
    const saved = JSON.parse(h.files.get('out/summary.json') as string)
    expect(saved[0].models).toEqual([
      {
        group: 'security',
        arm: 'with skills',
        runs: 1,
        covered: 1,
        models: [
          {
            model: 'opus',
            runs: 1,
            inputTokens: { total: 1000, mean: 1000, runs: 1 },
            cacheReadTokens: { total: 500, mean: 500, runs: 1 },
            cacheCreationTokens: null,
            outputTokens: { total: 50, mean: 50, runs: 1 },
            costUsd: { total: 3, mean: 3, runs: 1 },
          },
        ],
      },
    ])
  })

  it('honors --case, --pillar, --model, and --max-turns', async () => {
    stdoutSpy()
    const h = harness({
      'cases.json': JSON.stringify(CASES),
      'prompts/design.md': 'D',
      'prompts/security.md': 'S',
    })
    await runReviewBenchCli(
      [...BASE, '--case', 'n1', '--pillar', 'design', '--model', 'opus', '--max-turns', '7'],
      h.deps,
    )
    expect(h.prepared).toEqual(['n1'])
    expect(h.files.has('out/raw/design/n1.json')).toBe(true)
    expect(h.files.has('out/raw/security/n1.json')).toBe(false)
  })

  it('passes configured model and turns to claude', async () => {
    stdoutSpy()
    const seen: string[][] = []
    const h = harness({ 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'S' })
    const exec = h.deps.exec
    h.deps.exec = async (command, args, options) => {
      if (args[0] !== 'plugin') seen.push(args)
      return exec(command, args, options)
    }
    await runReviewBenchCli([...BASE, '--model', 'opus', '--max-turns', '7'], h.deps)
    expect(seen[0]?.[seen[0].indexOf('--model') + 1]).toBe('opus')
    expect(seen[0]?.[seen[0].indexOf('--max-turns') + 1]).toBe('7')
  })
})

describe('skill loads', () => {
  const stream = (skill: string) =>
    [
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'Skill', id: 's1', input: { skill } }] },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 's1' }] },
      }),
      HIT,
    ].join('\n')

  it('saves loaded skills and whether the Skill tool was available', async () => {
    stdoutSpy()
    const files = { 'cases.json': JSON.stringify(CASES), 'prompts/security.md': 'P' }
    const h = harness(files, async () => stream('rules:testing-rules'))
    await runReviewBenchCli(BASE, h.deps)
    const raw = JSON.parse(h.files.get('out/raw/security/p1.json') as string)
    expect(raw).toMatchObject({ skills: ['rules:testing-rules'], skillTool: true })
    const control = harness(files)
    await runReviewBenchCli([...BASE, '--no-rules'], control.deps)
    const saved = JSON.parse(control.files.get('out/raw/security/p1.json') as string)
    expect(saved).toMatchObject({ skills: [], skillTool: false })
    const summary = JSON.parse(control.files.get('out/summary.json') as string)
    expect(summary[0].summary.skills.skillsAvailable).toBe(false)
  })

  it('scores skills from saved raw results, counting old results as nothing loaded', async () => {
    stdoutSpy()
    const withSkills = (item: Record<string, unknown>) => ({
      ...item,
      expectedSkills: ['rules:testing-rules'],
    })
    const hit = JSON.parse(HIT).structured_output.findings.map((finding: object) => ({
      pillar: 'security',
      ...finding,
    }))
    const h = harness({
      'cases.json': JSON.stringify([
        withSkills(caseJson('p1', 'positive')),
        withSkills(caseJson('p2', 'positive')),
        withSkills(caseJson('n1', 'negative')),
      ]),
      'out/raw/security/p1.json': JSON.stringify({
        findings: hit,
        skills: ['rules:testing-rules'],
        skillTool: true,
      }),
      'out/raw/security/p2.json': JSON.stringify({ findings: hit }),
      'out/raw/security/n1.json': JSON.stringify({ findings: [], skills: ['other'] }),
    })
    await runReviewBenchCli(['--cases', 'cases.json', '--out', 'out', '--score-only'], h.deps)
    const markdown = h.files.get('out/summary.md') as string
    expect(markdown).toContain('| security | 3 | 100% | 100% | 0% (1) | 0.7 | 33% | 50% |')
    // Raw results saved before usage was recorded count as missing, not zero.
    expect(markdown).toContain('| security | 0 | n/a | n/a | n/a | n/a |')
    expect(markdown).toContain('| security | with skills | n/a | 0 of 0 of 3 | n/a |')
    expect(markdown).toContain('- security p2: caught without rules:testing-rules')
    expect(markdown).toContain('- security n1: missing rules:testing-rules')
    expect(markdown).not.toContain('Control run')
    const { skills } = JSON.parse(h.files.get('out/summary.json') as string)[0].summary
    expect(skills).toMatchObject({ grounded: 1, ungrounded: 1, loadedMissed: 0, missed: 0 })
  })
})

describe('runReviewBenchCli --score-only', () => {
  const scoreOnly = ['--cases', 'cases.json', '--out', 'out', '--score-only']

  it('scores existing results and reports missing and failed runs', async () => {
    stdoutSpy()
    const h = harness({
      'cases.json': JSON.stringify([...CASES, caseJson('p2', 'positive')]),
      'out/raw/security/p1.json': JSON.stringify({
        findings: [
          {
            pillar: 'security',
            severity: 'high',
            title: 'T',
            body: 'B',
            path: 'src/a.ts',
            line: 5,
          },
        ],
      }),
      'out/raw/security/p2.json': JSON.stringify({ error: 'boom' }),
    })
    await expect(runReviewBenchCli(scoreOnly, h.deps)).resolves.toBe(0)
    expect(h.prepared).toEqual([])
    expect(h.execCalls).toEqual([])
    const markdown = h.files.get('out/summary.md') as string
    expect(markdown).toContain('- security n1: not run')
    expect(markdown).toContain('- security p2: boom')
    expect(markdown).toContain('| security | 1 | 100% |')
  })

  it('judges results with --judge and labels the matching mode', async () => {
    stdoutSpy()
    const judgeOut = JSON.stringify({
      structured_output: { matches: [{ expected: 0, finding: 0 }] },
    })
    const miss = { pillar: 'security', severity: 'low', title: 'T', body: 'B', path: 'x.ts' }
    const h = harness(
      {
        'cases.json': JSON.stringify([...CASES, caseJson('p2', 'positive')]),
        'out/raw/security/p1.json': JSON.stringify({ findings: [miss] }),
        'out/raw/security/p2.json': JSON.stringify({ findings: [miss] }),
      },
      async () => {
        if (h.execCalls.length > 1) throw new Error('judge down')
        return judgeOut
      },
    )
    await expect(runReviewBenchCli([...scoreOnly, '--judge', 'haiku'], h.deps)).resolves.toBe(0)
    expect(h.execCalls).toHaveLength(2)
    expect(h.execCalls[0]?.args).toContain('haiku')
    const markdown = h.files.get('out/summary.md') as string
    expect(markdown).toContain('Matching: claims judged by haiku.')
    expect(markdown).toMatch(/- security p[12]: not judged/u)
    // The unjudged case is excluded, not scored by location.
    expect(markdown).toContain('| security | 1 | 100% |')
  })

  it('passes --baseline through to a paired control summary', async () => {
    stdoutSpy()
    const withSkills = { ...caseJson('p1', 'positive'), expectedSkills: ['rules:testing-rules'] }
    const hit = JSON.parse(HIT).structured_output.findings.map((finding: object) => ({
      pillar: 'security',
      ...finding,
    }))
    const h = harness({
      'cases.json': JSON.stringify([withSkills]),
      'out/raw/security/p1.json': JSON.stringify({
        findings: hit,
        skills: ['rules:testing-rules'],
      }),
      'ctl/raw/security/p1.json': JSON.stringify({
        findings: hit,
        skills: [],
        skillTool: false,
        usage: { costUsd: 1, byModel: { opus: { inputTokens: 7, costUsd: 1 } } },
      }),
    })
    await runReviewBenchCli([...scoreOnly, '--baseline', 'ctl'], h.deps)
    const markdown = h.files.get('out/summary.md') as string
    // Records saved before models were kept are n/a; the control arm is listed apart.
    expect(markdown).toContain('| security | with skills | n/a | 0 of 0 of 1 |')
    expect(markdown).toContain('| security | control | opus | 1 of 1 of 1 | 7 / 7 |')
    expect(markdown).toContain('Control recall')
    expect(markdown).toContain('- security: control caught p1: does not discriminate')
    await expect(
      runReviewBenchCli([...scoreOnly, '--baseline', 'nowhere'], h.deps),
    ).rejects.toThrow('--baseline nowhere has no raw results')
  })

  it('labels location matching without --judge', async () => {
    stdoutSpy()
    const h = harness({ 'cases.json': JSON.stringify(CASES) })
    await runReviewBenchCli(scoreOnly, h.deps)
    expect(h.files.get('out/summary.md')).toContain('Matching: file and line.')
  })
})
