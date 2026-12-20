import { writeFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { judgeInputs } from './judge-all.mts'
import { runReviewVerifierBenchCli } from './verifier-cli.mts'
import { gradeInputs } from './verifier-grade.mts'
import type { VerifierBenchDeps } from './verifier-snapshot.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

const caseJson = (id: string, kind: 'positive' | 'negative') => ({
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
      ? [{ pillar: 'design', severity: 'high', path: 'a.ts', lines: [1, 2], claim: 'c' }]
      : [],
})

const CASES = [caseJson('p1', 'positive'), caseJson('n1', 'negative'), caseJson('x1', 'negative')]
const FINDING = { pillar: 'design', severity: 'high', title: 'T', body: 'B' }

const PLUGINS = JSON.stringify([
  { id: 'rules@m', version: '1.0.0', enabled: true },
  { id: 'other@m', version: '1.0.0', enabled: true },
])

function harness(exec: VerifierBenchDeps['exec']) {
  const store = new Map<string, string>([
    ['cases.json', JSON.stringify(CASES)],
    ['refs/verifier.md', 'VERIFIER'],
    ['refs/pillars/_contract.md', 'CONTRACT'],
    ['refs/pillars/congruence.md', 'CONGRUENCE'],
    [
      'f/raw/design/p1.json',
      JSON.stringify({
        findings: [FINDING],
        judged: {
          model: 'opus',
          inputs: judgeInputs(CASES[0]?.expected as never, [FINDING] as never),
          assignment: [0],
        },
      }),
    ],
    ['f/raw/design/n1.json', JSON.stringify({ findings: [FINDING] })],
  ])
  const logs: string[] = []
  const staged: unknown[][] = []
  const deps: VerifierBenchDeps = {
    exec: async (command, args, options) =>
      args[0] === 'plugin' ? PLUGINS : exec(command, args, options),
    readFile: (path) => {
      const text = store.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    stageRules: async (item, snapshot) => {
      staged.push([item.id, snapshot.dir])
      return `digest-${item.id}`
    },
  }
  return { deps, store, logs, staged }
}

const BASE = ['--cases', 'cases.json', '--findings-from', 'f', '--out', 'o']

afterEach(() => {
  vi.restoreAllMocks()
})

const usage = (model: string, costUsd: number) => ({
  costUsd,
  turns: 1,
  durationMs: 1,
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  byModel: {
    [model]: {
      inputTokens: 100,
      outputTokens: 10,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      costUsd,
    },
  },
})

describe('runReviewVerifierBenchCli', () => {
  it('validates arguments', async () => {
    const { deps } = harness(async () => '')
    await expect(runReviewVerifierBenchCli(['--out', 'o'], deps)).rejects.toThrow(
      'bench-verifier needs --cases, --findings-from, and --out.',
    )
    await expect(runReviewVerifierBenchCli(BASE, deps)).rejects.toThrow(
      'bench-verifier needs --prompts.',
    )
  })

  it('verifies saved findings per case, records failures, and scores', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const directories: (string | undefined)[] = []
    const prompts: string[] = []
    const h = harness(async (_command, args, options) => {
      directories.push(options?.runDir)
      prompts.push(args[1] as string)
      if (options?.cwd === '/snap/n1') throw 'verifier crashed'
      return JSON.stringify({
        structured_output: { summary: 's', findings: [{ ...FINDING, sources: [0, 1] }] },
      })
    })
    const args = [...BASE, '--prompts', 'refs', '--jobs', '1', '--model', 'opus']
    await expect(runReviewVerifierBenchCli(args, h.deps)).resolves.toBe(0)
    expect(prompts[0]?.startsWith('VERIFIER\n\nCONTRACT\n\nCONGRUENCE\n\n## Benchmark run')).toBe(
      true,
    )
    expect(h.logs).toContain('skip x1: no pillar findings')
    expect(h.logs).toContain('verify p1')
    expect(h.logs).toContain('judge design n1')
    expect(new Set(directories)).toEqual(new Set(['o']))
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain(
      'Labels judged by opus; other blocking and high findings checked by opus.',
    )
    expect(markdown).toContain('| 1 | 100% | 100% → 100% | 100% | n/a (0) | 100% | 1.0 → 1.0 |')
    expect(markdown).toContain('- n1: verifier crashed')
    expect(out).toHaveBeenCalledWith(`${markdown.trimEnd()}\n`)
  })

  it('records only the cases this run verified, never a stale saved result', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(async (command, _args, options) => {
      if (command === 'git') return 'abc1234\n'
      // n1 has one low input finding, which needs no independent check.
      const small = options?.cwd === '/snap/n1'
      const finding = small
        ? { ...FINDING, severity: 'low', sources: [0] }
        : { ...FINDING, sources: [0, 1] }
      return JSON.stringify({ structured_output: { summary: 's', findings: [finding] } })
    })
    h.store.set(
      'f/raw/design/n1.json',
      JSON.stringify({ findings: [{ ...FINDING, severity: 'low' }] }),
    )
    const args = [...BASE, '--prompts', 'refs', '--jobs', '1', '--record', 'r.json']
    await runReviewVerifierBenchCli(args, h.deps)
    const saved = () => JSON.parse(h.store.get('r.json') ?? '{"cases":{}}') as { cases: object }
    expect(Object.keys(saved().cases)).toEqual(['n1', 'p1'])
    expect(saved().cases).toMatchObject({
      p1: { verifier: { 'with-skills': { model: 'sonnet', judge: 'opus', commit: 'abc1234' } } },
    })
    // n1 now has no pillar findings, so this run skips it, but its old graded output stays in o/.
    h.store.delete('f/raw/design/n1.json')
    h.store.delete('r.json')
    await runReviewVerifierBenchCli(args, h.deps)
    expect(h.logs).toContain('skip n1: no pillar findings')
    expect(Object.keys(saved().cases)).toEqual(['p1'])
    h.store.delete('r.json')
    await runReviewVerifierBenchCli([...BASE, '--score-only', '--record', 'r.json'], h.deps)
    expect(Object.keys(saved().cases)).toEqual(['n1', 'p1'])
    expect(h.logs).toContain('record: 2 saved result(s) in o')
  })

  it('records a saved summary-claims grade apart from the finding count', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(async (command) =>
      command === 'git'
        ? 'abc1234\n'
        : JSON.stringify({
            structured_output: { summary: 's', findings: [{ ...FINDING, sources: [0, 1] }] },
          }),
    )
    const args = [...BASE, '--prompts', 'refs', '--jobs', '1', '--case', 'p1', '--record', 'r.json']
    await runReviewVerifierBenchCli(args, h.deps)
    const saved = JSON.parse(h.store.get('o/raw/p1.json') as string) as { graded: object }
    saved.graded = { ...saved.graded, summary: { must: [true], mustNot: [false], passed: true } }
    h.store.set('o/raw/p1.json', JSON.stringify(saved))
    await runReviewVerifierBenchCli([...BASE, '--score-only', '--record', 'r.json'], h.deps)
    const record = JSON.parse(h.store.get('r.json') as string) as {
      cases: { p1: { verifier: { 'with-skills': object } } }
    }
    expect(record.cases.p1.verifier['with-skills']).toMatchObject({
      summary: { passed: 1, total: 1 },
    })
  })

  it('stamps a resumed output saved before model and arm were recorded, and records it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(async (command) =>
      command === 'git'
        ? 'abc1234\n'
        : JSON.stringify({
            structured_output: { summary: 's', findings: [{ ...FINDING, sources: [0, 1] }] },
          }),
    )
    const args = [...BASE, '--prompts', 'refs', '--jobs', '1', '--case', 'p1', '--record', 'r.json']
    await runReviewVerifierBenchCli(args, h.deps)
    const old = JSON.parse(h.store.get('o/raw/p1.json') as string) as Record<string, unknown>
    delete old.model
    delete old.noRules
    h.store.set('o/raw/p1.json', JSON.stringify(old))
    h.store.delete('r.json')
    await runReviewVerifierBenchCli(args, h.deps)
    expect(h.logs.filter((line) => line === 'verify p1')).toHaveLength(1)
    expect(JSON.parse(h.store.get('o/raw/p1.json') as string)).toMatchObject({
      model: 'sonnet',
      noRules: false,
    })
    expect(JSON.parse(h.store.get('r.json') as string).cases).toHaveProperty('p1')
  })

  it('stops on a malformed record before any model call', async () => {
    const h = harness(async () => {
      throw new Error('no model call expected')
    })
    h.store.set('r.json', '{}')
    await expect(
      runReviewVerifierBenchCli([...BASE, '--prompts', 'refs', '--record', 'r.json'], h.deps),
    ).rejects.toThrow('r.json: version must be 1')
  })

  it('stages rules into each verifier snapshot', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(async () =>
      JSON.stringify({ structured_output: { summary: 's', findings: [] } }),
    )
    const args = [...BASE, '--prompts', 'refs', '--case', 'p1']
    await runReviewVerifierBenchCli(args, h.deps)
    expect(h.staged).toEqual([['p1', '/snap/p1']])
    const saved = JSON.parse(h.store.get('o/raw/p1.json') as string) as { inputs: string }
    expect(saved.inputs).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('stages nothing with --no-rules and keys the saved output on the rules digest', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const exec = vi.fn(async (_command: string, _args: string[]) =>
      JSON.stringify({ structured_output: { summary: 's', findings: [] } }),
    )
    const h = harness(exec)
    const args = [...BASE, '--prompts', 'refs', '--case', 'p1']
    await runReviewVerifierBenchCli([...args, '--no-rules'], h.deps)
    expect(h.staged).toEqual([])
    const control = (JSON.parse(h.store.get('o/raw/p1.json') as string) as { inputs: string })
      .inputs
    const runs = () => exec.mock.calls.filter(([, a]) => String(a[1]).includes('VERIFIER')).length
    expect(runs()).toBe(1)
    await runReviewVerifierBenchCli([...args, '--no-rules'], h.deps)
    expect(runs()).toBe(1)
    // Staging rules changes the run's inputs, so the control output is not reused.
    await runReviewVerifierBenchCli(args, h.deps)
    expect(runs()).toBe(2)
    expect(h.staged).toHaveLength(1)
    const staged = (JSON.parse(h.store.get('o/raw/p1.json') as string) as { inputs: string }).inputs
    expect(staged).not.toBe(control)
  })

  it('scores saved runs only with --score-only', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const exec = vi.fn(async () => '')
    const h = harness(exec)
    const input = { findings: [FINDING], real: [], planted: [] }
    const output = { summary: '', findings: [], questions: [], sources: [] }
    const n1 = CASES[1] as never
    const graded = {
      judge: 'haiku',
      checker: 'opus',
      inputs: gradeInputs(n1, output, ['haiku', 'opus']),
      added: [],
      checks: [],
      checkUsage: usage('opus', 3),
    }
    h.store.set('o/raw/n1.json', JSON.stringify({ input, output, graded, usage: usage('opus', 2) }))
    h.store.set('o/raw/p1.json', JSON.stringify({ input, output }))
    h.store.set('o/raw/x1.json', JSON.stringify({ input, output, usage: usage('opus', 1) }))
    await runReviewVerifierBenchCli([...BASE, '--score-only', '--judge', 'haiku'], h.deps)
    expect(exec).not.toHaveBeenCalled()
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain('judged by haiku')
    expect(markdown).toContain('| 1 | n/a | n/a → n/a | n/a | n/a (0) | n/a | 1.0 → 0.0 |')
    expect(markdown).toContain('- x1: not graded')
    expect(markdown).toContain('| Group | Arm | Model | Runs | Input |')
    expect(markdown).toContain('| verifier | with skills | opus | 2 of 2 of 3 | 200 / 100 |')
    expect(markdown).toContain('| checker | with skills | opus | 1 of 1 of 1 | 100 / 100 |')
    const saved = JSON.parse(h.store.get('o/summary.json') as string)
    expect(saved.models.map((group: { group: string }) => group.group)).toEqual([
      'verifier',
      'checker',
    ])
  })

  it('reuses a saved verifier output only while its run inputs match', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const exec = vi.fn(async () =>
      JSON.stringify({
        structured_output: { summary: 's', findings: [{ ...FINDING, sources: [0, 1] }] },
      }),
    )
    const h = harness(exec)
    const args = [...BASE, '--prompts', 'refs', '--case', 'p1']
    const callsAfter = async (extra: string[] = []) => {
      await runReviewVerifierBenchCli([...args, ...extra], h.deps)
      return exec.mock.calls.length
    }
    expect(await callsAfter()).toBe(1)
    expect(await callsAfter()).toBe(1)
    expect(JSON.parse(h.store.get('o/raw/p1.json') as string).graded.added).toEqual([null])
    expect(await callsAfter(['--model', 'opus'])).toBe(2)
    expect(await callsAfter(['--model', 'opus', '--max-turns', '9'])).toBe(3)
    h.store.set('refs/verifier.md', 'EDITED')
    expect(await callsAfter(['--model', 'opus', '--max-turns', '9'])).toBe(4)
  })

  it('repeats a saved verifier output that has no run inputs', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const exec = vi.fn(async () =>
      JSON.stringify({ structured_output: { summary: 's', findings: [] } }),
    )
    const h = harness(exec)
    const output = { summary: '', findings: [], questions: [], sources: [] }
    h.store.set(
      'o/raw/p1.json',
      JSON.stringify({ input: { findings: [], real: [], planted: [] }, output }),
    )
    await runReviewVerifierBenchCli([...BASE, '--prompts', 'refs', '--case', 'p1'], h.deps)
    expect(exec).toHaveBeenCalled()
  })

  it('runs without plugin settings when plugins cannot be listed', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const exec = vi.fn(async () =>
      JSON.stringify({ structured_output: { summary: 's', findings: [] } }),
    )
    const h = harness(exec)
    // A case with answerable notes also reads rule text from the installs, so it goes on without any.
    const note = {
      thread: 'PRRT_1',
      login: 'a',
      url: 'https://x.test/1',
      where: 'a.ts:1',
      text: 'T',
      replies: [],
    }
    const answerable = [{ note, expect: 'leave' }]
    h.store.set('cases.json', JSON.stringify([{ ...caseJson('p1', 'positive'), answerable }]))
    const listing = h.deps.exec
    h.deps.exec = async (command, args, options) => {
      if (args[0] === 'plugin') throw new Error('no claude')
      return listing(command, args, options)
    }
    await runReviewVerifierBenchCli([...BASE, '--prompts', 'refs', '--case', 'p1'], h.deps)
    expect(h.logs).toContain('plugins: no claude')
    const args = (exec.mock.calls[0] as unknown as [string, string[]])[1]
    expect(args).toContain('{"advisorModel":""}')
  })

  it('records a case whose labeled pillar is not judged instead of verifying it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const exec = vi.fn(async () => {
      throw new Error('judge down')
    })
    const h = harness(exec)
    h.store.set('f/raw/design/p1.json', JSON.stringify({ findings: [FINDING] }))
    await runReviewVerifierBenchCli([...BASE, '--prompts', 'refs', '--case', 'p1'], h.deps)
    expect(exec).toHaveBeenCalledTimes(1)
    expect(h.store.get('o/summary.md')).toContain('- p1: design findings are not judged by opus.')
  })

  it('reports cases with no saved run', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(async () => '')
    await runReviewVerifierBenchCli([...BASE, '--score-only'], h.deps)
    const markdown = h.store.get('o/summary.md') as string
    for (const id of ['p1', 'n1', 'x1']) expect(markdown).toContain(`- ${id}: not run`)
  })

  it('records non-crashing errors from Error instances', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(async () => {
      throw new Error('bad')
    })
    h.deps.exists = (path) => path !== 'f/raw/design/n1.json' && h.store.has(path)
    await runReviewVerifierBenchCli([...BASE, '--prompts', 'refs', '--case', 'p1'], h.deps)
    expect(h.store.get('o/summary.md')).toContain('- p1: bad')
  })
})

describe('runReviewVerifierBenchCli --harness', () => {
  const GRANT = ['--harness', 'codex', '--model', 'gpt-x', '--reads-outside-checkout']
  const RUN = [...BASE, '--prompts', 'refs', '--case', 'p1', '--no-rules', ...GRANT]
  const claudeOutput = JSON.stringify({
    structured_output: { summary: 's', findings: [{ ...FINDING, sources: [0, 1] }] },
  })

  function codexHarness() {
    const calls: Array<[string, string[]]> = []
    const h = harness(async (command, args) => {
      calls.push([command, args])
      if (command !== 'codex') return claudeOutput
      const out = args[args.indexOf('-o') + 1] as string
      writeFileSync(
        out,
        JSON.stringify({ summary: 's', findings: [{ ...FINDING, sources: [0, 1] }] }),
      )
      return JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 3 } })
    })
    return { ...h, calls }
  }

  it('runs only the verifier on Codex and labels the output', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = codexHarness()
    await runReviewVerifierBenchCli(RUN, h.deps)
    const verifier = h.calls.filter(([command, args]) => command === 'codex' && args[0] === 'exec')
    expect(verifier).toHaveLength(1)
    expect(verifier[0]?.[1]).toContain('gpt-x')
    expect(JSON.parse(h.store.get('o/raw/p1.json') as string).harness).toBe('codex')
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain('Harness: verifier on codex; the judge and checker stay on Claude.')
    expect(String(stdout.mock.calls.at(-1)?.[0])).toContain('Harness: verifier on codex')
    const saved = JSON.parse(h.store.get('o/summary.json') as string)
    expect(saved.models[0].harness).toBe('codex')
  })

  it('labels a --score-only run from the saved results', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = codexHarness()
    await runReviewVerifierBenchCli(RUN, h.deps)
    await runReviewVerifierBenchCli([...BASE, '--case', 'p1', '--score-only'], h.deps)
    expect(h.store.get('o/summary.md')).toContain('Harness: verifier on codex')
  })

  it('reruns a saved verifier output made on another harness', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = codexHarness()
    await runReviewVerifierBenchCli(
      [...BASE, '--prompts', 'refs', '--case', 'p1', '--no-rules'],
      h.deps,
    )
    expect(h.calls.some(([command]) => command === 'codex')).toBe(false)
    expect(h.store.get('o/summary.md')).not.toContain('Harness:')
    const raw = JSON.parse(h.store.get('o/raw/p1.json') as string)
    expect(raw).not.toHaveProperty('harness')
    await runReviewVerifierBenchCli(RUN, h.deps)
    expect(h.calls.some(([command]) => command === 'codex')).toBe(true)
  })

  it('leaves a Claude run unlabeled with --harness claude', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = codexHarness()
    const args = [...BASE, '--prompts', 'refs', '--case', 'p1', '--no-rules', '--harness', 'claude']
    await runReviewVerifierBenchCli(args, h.deps)
    expect(h.calls.some(([command]) => command === 'codex')).toBe(false)
    expect(h.store.get('o/summary.md')).not.toContain('Harness:')
  })

  it('runs a harness that needs no outside-checkout grant without it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const calls: string[] = []
    const h = harness(async (command) => {
      calls.push(command)
      throw new Error('grok down')
    })
    const args = [...BASE, '--prompts', 'refs', '--case', 'p1', '--no-rules']
    await runReviewVerifierBenchCli([...args, '--harness', 'grok', '--model', 'm'], h.deps)
    expect(calls).toEqual(['grok'])
    expect(h.store.get('o/summary.md')).toContain('- p1:')
  })

  it('stops before any work on a bad harness option', async () => {
    const h = codexHarness()
    const plain = [...BASE, '--prompts', 'refs', '--no-rules']
    const refused = async (extra: string[]) =>
      runReviewVerifierBenchCli([...plain, ...extra], h.deps).catch((e: Error) => e.message)
    expect(await refused(['--reads-outside-checkout'])).toContain('needs --harness')
    expect(await refused(['--harness', 'claude', '--reads-outside-checkout'])).toContain(
      'applies to a non-Claude --harness',
    )
    expect(await refused(['--harness', 'nope', '--model', 'm'])).toContain('unknown harness "nope"')
    expect(await refused(['--harness', 'codex'])).toContain('needs --model')
    expect(await refused(['--harness', 'codex', '--model', 'm'])).toContain(
      'cannot run the verifier',
    )
    expect(h.calls).toEqual([])
  })
})
