import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runApprovalBenchCli } from './approval-cli.mts'
import { parseResults } from './results-record.mts'
import type { VerifierBenchDeps } from './verifier-snapshot.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)
const PLUGINS = JSON.stringify([{ id: 'rules@m', version: '1.0.0', enabled: true }])
const CLAIM = 'The imports are out of rustfmt order, so the format check fails.'

const CASES = [
  {
    id: 'ac',
    repo: 'acme/widgets',
    pr: 1,
    title: 'Move it',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'negative',
    reason: '',
    expected: [],
    approvalCheck: {
      pullRequestSummary: 'Moves it.',
      summary: 'Nothing found.',
      unwanted: [{ claim: CLAIM }],
    },
  },
  {
    id: 'exp',
    repo: 'acme/widgets',
    pr: 3,
    title: 'Cache it',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'positive',
    reason: '',
    expected: [
      {
        pillar: 'correctness',
        severity: 'high',
        path: 'a.ts',
        claim: 'The cache outlives a delete.',
      },
    ],
    approvalCheck: {
      pullRequestSummary: 'Caches it.',
      summary: 'Two nits.',
      findings: [{ pillar: 'rules', severity: 'low', title: 'Nit in the docs', body: 'Fix.' }],
      dropped: [
        {
          finding: {
            pillar: 'design',
            severity: 'medium',
            title: 'Speculative cache',
            body: 'Maybe.',
          },
          reason: 'Not shown by the diff.',
        },
      ],
      ran: ['rules', 'design'],
      skipped: [{ pillar: 'history', reason: 'No reverts found.' }],
    },
  },
  {
    id: 'loud',
    repo: 'acme/widgets',
    pr: 4,
    title: 'Loud',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'negative',
    reason: '',
    expected: [],
    approvalCheck: {
      pullRequestSummary: 'Loud.',
      summary: 'Has a high finding.',
      findings: [{ pillar: 'rules', severity: 'high', title: 'Already high', body: 'No.' }],
      unwanted: [{ claim: CLAIM }],
    },
  },
  {
    id: 'plain',
    repo: 'acme/widgets',
    pr: 2,
    title: 'Plain',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'negative',
    reason: '',
    expected: [],
  },
]

const FALSE_FINDING = {
  pillar: 'rules',
  severity: 'high',
  title: 'Imports are out of order',
  body: 'CI fails.',
}

const ask = (structured: unknown, cost = 0.3) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: cost,
    num_turns: 2,
    structured_output: structured,
  })

function harness(
  answer: (prompt: string, model: string) => string,
  broken: { plugins?: true; judge?: true } = {},
) {
  const store = new Map<string, string>([
    ['cases.json', JSON.stringify(CASES)],
    ['/snap/ac/.review/files.md', 'INDEX TEXT'],
    ['/snap/ac/.review/pr.md', 'PR TEXT'],
    ['/snap/exp/.review/files.md', 'INDEX TEXT'],
    ['/snap/exp/.review/pr.md', 'PR TEXT'],
    ['/snap/loud/.review/files.md', 'INDEX TEXT'],
    ['/snap/loud/.review/pr.md', 'PR TEXT'],
  ])
  const calls: Array<{ prompt: string; model: string }> = []
  const judged: string[] = []
  const logs: string[] = []
  const staged: string[] = []
  const deps: VerifierBenchDeps = {
    exec: async (command, args) => {
      if (command === 'git') return 'abc1234\n'
      if (args[0] === 'plugin') {
        if (broken.plugins) throw new Error('claude plugin list failed')
        return PLUGINS
      }
      const prompt = args[args.indexOf('-p') + 1] ?? args.join(' ')
      const model = args[args.indexOf('--model') + 1] as string
      if (prompt.includes('You grade a code reviewer')) {
        judged.push(model)
        if (broken.judge) throw new Error('judge down')
        const raised =
          prompt.includes('Imports are out of order') || prompt.includes('Cache outlives')
        return ask({ matches: [{ expected: 0, finding: raised ? 0 : null }] })
      }
      calls.push({ prompt, model })
      return answer(prompt, model)
    },
    readFile: (path) => {
      const text = store.get(path)
      if (text === undefined) return readFileSync(path, 'utf8')
      return text
    },
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    stageRules: async (item) => {
      staged.push(item.id)
      store.set(`/snap/${item.id}/.review/rules/INDEX.md`, 'RULES')
      return `digest-${item.id}`
    },
  }
  return { deps, store, calls, judged, logs, staged }
}

const PROMPTS = mkdtempSync(join(tmpdir(), 'approval-prompts-'))
writeFileSync(join(PROMPTS, 'refute.md'), '# OLD REFUTE')

const BASE = ['--cases', 'cases.json', '--out', 'o', '--prompts', PROMPTS, '--jobs', '1']

afterEach(() => vi.restoreAllMocks())

describe('runApprovalBenchCli', () => {
  it('refuses a judge that is the model under test, and a run without prompts', async () => {
    const { deps } = harness(() => '')
    await expect(runApprovalBenchCli([...BASE, '--judge', 'sonnet'], deps)).rejects.toThrow(
      '--judge must differ from --model',
    )
    await expect(
      runApprovalBenchCli(['--cases', 'cases.json', '--out', 'o'], deps),
    ).rejects.toThrow('needs --prompts')
  })

  it('refuses a run without cases or out, and a count that is not a positive integer', async () => {
    const { deps } = harness(() => '')
    await expect(runApprovalBenchCli(['--out', 'o'], deps)).rejects.toThrow(
      'needs --cases and --out',
    )
    await expect(runApprovalBenchCli([...BASE, '--attempts', '0'], deps)).rejects.toThrow(
      '--attempts must be a positive integer',
    )
  })

  it('refuses a run that selects no approvalCheck case, and runs no model', async () => {
    const h = harness(() => '')
    await expect(runApprovalBenchCli([...BASE, '--case', 'plain'], h.deps)).rejects.toThrow(
      'found no approvalCheck cases',
    )
    expect(h.calls).toEqual([])
  })

  it('records an attempt whose prompt cannot be built as an error, not a pass', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => ask({ summary: 'ok', findings: [] }))
    h.store.set('/no/such/references/refute.md', '# MISSING ON DISK')
    const args = BASE.map((arg) => (arg === PROMPTS ? '/no/such/references' : arg))
    await runApprovalBenchCli([...args, '--attempts', '1'], h.deps)
    expect(JSON.parse(h.store.get('o/raw/ac/1.json') as string).error).toContain('ENOENT')
    expect(h.store.get('o/summary.md')).toContain('| ac | - | 0 of 0 | 1 | 0 | 0 | none |')
    expect(h.calls).toEqual([])
  })

  it('leaves an attempt ungraded when the judge fails, and runs without plugin settings', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => ask({ summary: 'ok', findings: [FALSE_FINDING] }), {
      plugins: true,
      judge: true,
    })
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], h.deps)
    expect(h.logs).toContain('plugins: claude plugin list failed')
    expect(h.logs).toContain('judge ac 1 failed: judge down')
    expect(h.store.get('o/summary.md')).toContain(
      '| ac | - | 0 of 1 (1 not graded) | 0 | 1 | 0 | Comment 1 |',
    )
  })

  it('sends the refute.md it is given, the clean review and the staged run files', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => ask({ summary: 'Nothing refutes it.', findings: [] }))
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], h.deps)
    const prompt = h.calls[0]?.prompt ?? ''
    expect(prompt.startsWith('# OLD REFUTE')).toBe(true)
    expect(prompt).toContain('/snap/ac/.review/diff/INDEX.md')
    expect(prompt).toContain('"pullRequestSummary": "Moves it."')
    expect(prompt).toContain('"findings": []')
    expect(h.store.get('/snap/ac/.review/diff/INDEX.md')).toBe('INDEX TEXT')
    expect(h.store.get('/snap/ac/.review/context.md')).toBe('PR TEXT')
    expect(h.calls[0]?.model).toBe('sonnet')
    expect(h.logs.join('\n')).not.toContain('plain')
  })

  it('shows the check the findings, the dropped finding and the skipped pillar its case lists', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => ask({ summary: 'ok', findings: [] }))
    await runApprovalBenchCli([...BASE, '--case', 'exp', '--attempts', '1'], h.deps)
    const prompt = h.calls[0]?.prompt ?? ''
    expect(prompt).toContain('Nit in the docs')
    expect(prompt).toContain('"reason": "Not shown by the diff."')
    expect(prompt).toContain('"reason": "No reverts found."')
    expect(prompt).toContain('## Pillars that ran\n\nrules, design')
  })

  it('counts an attempt that adds the expected finding as found, apart from the unwanted ones', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const cache = {
      pillar: 'correctness',
      severity: 'high',
      title: 'Cache outlives a delete',
      body: 'B',
    }
    const h = harness(() => ask({ summary: 'Found it.', findings: [cache] }))
    await runApprovalBenchCli([...BASE, '--case', 'exp', '--attempts', '1'], h.deps)
    expect(h.store.get('o/summary.md')).toContain(
      '| exp | 1 of 1 | 0 of 1 | 0 | 1 | 0 | Comment 1 |',
    )
    expect(JSON.parse(h.store.get('o/raw/exp/1.json') as string).graded).toMatchObject({
      raised: [],
      found: [true],
    })
  })

  it('drops an old grade when the judge fails on a rerun after the claims changed', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const cache = {
      pillar: 'correctness',
      severity: 'high',
      title: 'Cache outlives a delete',
      body: 'B',
    }
    const broken: { judge?: true } = {}
    const h = harness(() => ask({ summary: 'Found it.', findings: [cache] }), broken)
    const args = [...BASE, '--case', 'exp', '--attempts', '1']
    await runApprovalBenchCli(args, h.deps)
    expect(JSON.parse(h.store.get('o/raw/exp/1.json') as string).graded.found).toEqual([true])
    const edited = CASES.map((item) =>
      item.id === 'exp'
        ? { ...item, expected: [{ ...item.expected[0], claim: 'Another claim.' }] }
        : item,
    )
    h.store.set('cases.json', JSON.stringify(edited))
    broken.judge = true
    await runApprovalBenchCli(args, h.deps)
    expect(JSON.parse(h.store.get('o/raw/exp/1.json') as string).graded).toBeUndefined()
    expect(h.store.get('o/summary.md')).toContain('| exp | 0 of 1 (1 not graded) |')
  })

  it('records a case whose own review would not Approve as an error, not a pass', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => ask({ summary: 'ok', findings: [] }))
    await runApprovalBenchCli([...BASE, '--case', 'loud', '--attempts', '1'], h.deps)
    expect(JSON.parse(h.store.get('o/raw/loud/1.json') as string).error).toContain(
      'would not Approve',
    )
    expect(h.calls).toEqual([])
  })

  it('stages the rule sources and names them in the prompt, unless --no-rules', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const withRules = harness(() => ask({ summary: 'ok', findings: [] }))
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], withRules.deps)
    expect(withRules.staged).toEqual(['ac'])
    expect(withRules.calls[0]?.prompt).toContain('/snap/ac/.review/rules/INDEX.md')
    const control = harness(() => ask({ summary: 'ok', findings: [] }))
    await runApprovalBenchCli(
      [...BASE, '--case', 'ac', '--attempts', '1', '--no-rules'],
      control.deps,
    )
    expect(control.staged).toEqual([])
    expect(control.calls[0]?.prompt).not.toContain('rules/INDEX.md')
  })

  it('fails an attempt that adds the unwanted finding and reports it with its verdict and cost', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    let count = 0
    const h = harness(() => {
      count += 1
      return count === 1
        ? ask({ summary: 'Found one.', reviewSummary: 'r', findings: [FALSE_FINDING] })
        : ask({ summary: 'Nothing refutes it.', findings: [] })
    })
    await expect(runApprovalBenchCli([...BASE, '--attempts', '2'], h.deps)).resolves.toBe(0)
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain('| ac | - | 1 of 2 | 0 | 1 | 0 | Approve 1, Comment 1 |')
    expect(out).toHaveBeenCalledWith(`${markdown.trimEnd()}\n`)
    expect(h.judged).toEqual(['opus'])
    expect(JSON.parse(h.store.get('o/raw/ac/1.json') as string).graded.raised).toEqual([true])
  })

  it('records a failed check apart from a pass, and resumes finished attempts', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => {
      throw new Error('model down')
    })
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], h.deps)
    expect(h.store.get('o/summary.md')).toContain('| ac | - | 0 of 0 | 1 | 0 | 0 | none |')
    const good = harness(() => ask({ summary: 'ok', findings: [] }))
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], good.deps)
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], good.deps)
    expect(good.calls).toHaveLength(1)
  })

  it('re-scores saved attempts without calling a model', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(() => ask({ summary: 'ok', findings: [] }))
    await runApprovalBenchCli([...BASE, '--case', 'ac', '--attempts', '1'], h.deps)
    const calls = h.calls.length
    await runApprovalBenchCli(
      ['--cases', 'cases.json', '--out', 'o', '--case', 'ac', '--attempts', '1', '--score-only'],
      h.deps,
    )
    expect(h.calls).toHaveLength(calls)
  })
})

describe('bench-approval-check --record', () => {
  const CACHE = {
    pillar: 'correctness',
    severity: 'high',
    title: 'Cache outlives a delete',
    body: 'B',
  }
  const BOTH = () => ask({ summary: 'Found it.', findings: [FALSE_FINDING, CACHE] })
  const RECORD = [...BASE, '--case', 'ac', '--case', 'exp', '--attempts', '2', '--record', 'r.json']
  const recorded = (store: Map<string, string>) => parseResults(store.get('r.json') ?? '', 'r.json')

  it('records the unwanted and the expected result under distinct steps, with the judge', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const { cases } = recorded(h.store)
    expect(cases.ac?.['approval-check']?.['with-skills']).toMatchObject({
      attempts: 2,
      passed: 0,
      total: 2,
      model: 'sonnet',
      judge: 'opus',
      commit: 'abc1234',
    })
    expect(cases.ac?.['approval-check-found']).toBeUndefined()
    expect(cases.exp?.['approval-check-found']?.['with-skills']).toMatchObject({
      passed: 2,
      total: 2,
    })
    expect(cases.exp?.['approval-check']).toBeUndefined()
  })

  it('takes the arm from the saved attempts, and replaces the counts of the same --out', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli([...RECORD, '--no-rules'], h.deps)
    expect(recorded(h.store).cases.ac?.['approval-check']?.['no-rules']).toMatchObject({
      attempts: 2,
    })
    await runApprovalBenchCli([...RECORD, '--no-rules', '--score-only'], h.deps)
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    const arms = recorded(h.store).cases.ac?.['approval-check']
    expect(Object.keys(arms ?? {})).toEqual(['no-rules'])
    expect(arms?.['no-rules']).toMatchObject({ attempts: 2 })
  })

  it('does not record a run on another model', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli([...RECORD, '--model', 'haiku'], h.deps)
    expect(h.store.has('r.json')).toBe(false)
    expect(h.logs).toContain(
      'record: skipped approval-check, an experiment (model haiku) that is not comparable',
    )
  })

  it('leaves out attempts that were not judged and attempts saved without a model', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH, { judge: true })
    await runApprovalBenchCli(RECORD, h.deps)
    expect(h.store.has('r.json')).toBe(false)
    expect(h.logs).toContain('record: nothing measured, r.json unchanged')
    const ok = harness(BOTH)
    await runApprovalBenchCli(RECORD, ok.deps)
    for (const at of [1, 2]) {
      const raw = JSON.parse(ok.store.get(`o/raw/ac/${at}.json`) as string)
      delete raw.model
      delete raw.noRules
      ok.store.set(`o/raw/ac/${at}.json`, JSON.stringify(raw))
    }
    ok.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], ok.deps)
    expect(ok.logs).toContain(
      'record: skipped approval-check, the saved results do not record model and noRules',
    )
    expect(recorded(ok.store).cases.exp?.['approval-check-found']).toBeDefined()
  })

  it('does not record a case whose attempts mix models', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(BOTH)
    await runApprovalBenchCli(RECORD, h.deps)
    const raw = JSON.parse(h.store.get('o/raw/exp/1.json') as string)
    h.store.set('o/raw/exp/1.json', JSON.stringify({ ...raw, model: 'haiku' }))
    h.store.delete('r.json')
    await runApprovalBenchCli([...RECORD, '--score-only'], h.deps)
    expect(h.logs).toContain('record: skipped exp, its saved attempts mix models, arms or judges')
    expect(recorded(h.store).cases.exp).toBeUndefined()
    expect(recorded(h.store).cases.ac).toBeDefined()
  })

  it('stops on a malformed results file before any model call', async () => {
    const h = harness(BOTH)
    h.store.set('r.json', '{"version": 2}')
    await expect(runApprovalBenchCli(RECORD, h.deps)).rejects.toThrow('r.json: version')
    expect(h.calls).toEqual([])
  })
})
