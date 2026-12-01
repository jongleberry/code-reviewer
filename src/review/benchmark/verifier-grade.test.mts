import { describe, expect, it } from 'vitest'

import type { Finding } from '../finding.mts'
import type { EvalCase } from './cases.mts'
import { gradeAll, gradeInputs, type VerifierRaw } from './verifier-grade.mts'
import type { VerifierBenchDeps } from './verifier-snapshot.mts'

const finding = (severity: Finding['severity'], title = 't'): Finding => ({
  pillar: 'design',
  severity,
  title,
  body: 'b',
})

const ITEM: EvalCase = {
  id: 'p1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'T',
  baseSha: 'a',
  headSha: 'b',
  kind: 'positive',
  reason: '',
  expected: [{ pillar: 'design', severity: 'high', path: null, lines: null, claim: 'c' }],
}

const OPTIONS = {
  findingsFrom: 'f',
  out: 'o',
  judge: 'sonnet',
  checker: 'opus',
  maxTurns: 5,
  jobs: 1,
  noRules: false,
}

function harness(raws: Record<string, VerifierRaw>, exec: VerifierBenchDeps['exec']) {
  const store = new Map(
    Object.entries(raws).map(([id, raw]) => [`o/raw/${id}.json`, JSON.stringify(raw)]),
  )
  const logs: string[] = []
  const prepared: string[] = []
  const staged: unknown[][] = []
  const deps: VerifierBenchDeps = {
    exec,
    readFile: (path) => store.get(path) as string,
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: (line) => void logs.push(line),
    prepare: async (item) => {
      prepared.push(item.id)
      return { dir: `/snap/${item.id}`, diff: '', body: '' }
    },
    stageRules: async (item, snapshot) => {
      staged.push([item.id, snapshot.dir])
      return 'digest'
    },
  }
  return { deps, store, logs, prepared, staged }
}

const input = { findings: [finding('high')], real: [], planted: [] }

describe('gradeAll', () => {
  it('judges added findings, then checks uncredited blocking and high findings', async () => {
    // Output 0 confirms a noise input, output 1 is added and raises the label, output 2 is added noise.
    const output = {
      questions: [],
      summary: '',
      findings: [finding('high'), finding('blocking', 'label'), finding('high', 'noise')],
      sources: [[0], [], []],
    }
    const calls: string[] = []
    const h = harness({ p1: { input, inputs: 'run', output } }, async (_command, args, options) => {
      if (args[0] === 'plugin') return '[]'
      const prompt = args[1] as string
      if (options?.cwd === undefined) {
        calls.push('judge')
        return JSON.stringify({ structured_output: { matches: [{ expected: 0, finding: 0 }] } })
      }
      calls.push(`check ${prompt.includes('"index": 2')} ${prompt.includes('"index": 0')}`)
      return JSON.stringify({
        type: 'result',
        total_cost_usd: 0.3,
        modelUsage: { opus: { outputTokens: 7, costUSD: 0.3 } },
        structured_output: { verdicts: [{ index: 2, holds: false, reason: 'wrong' }] },
      })
    })
    await gradeAll([ITEM], OPTIONS, h.deps)
    expect(calls).toEqual(['judge', 'check true true'])
    const graded = JSON.parse(h.store.get('o/raw/p1.json') as string).graded
    expect(graded).toEqual({
      judge: 'sonnet',
      checker: 'opus',
      inputs: gradeInputs(ITEM, output, ['sonnet', 'opus']),
      added: [0],
      checks: [null, null, { holds: false, reason: 'wrong' }],
      checkUsage: expect.objectContaining({
        costUsd: 0.3,
        byModel: {
          opus: {
            inputTokens: null,
            outputTokens: 7,
            cacheReadTokens: null,
            cacheCreationTokens: null,
            costUsd: 0.3,
          },
        },
      }),
    })
    // A current grade is reused.
    calls.length = 0
    await gradeAll([ITEM], OPTIONS, h.deps)
    expect(calls).toEqual([])
  })

  it('judges the summary claims once for a case that declares them, and never otherwise', async () => {
    const output = { summary: 's', findings: [], questions: [], sources: [] }
    const withClaims = { ...ITEM, expectedSummary: { must: ['m'], mustNot: ['n'] } }
    const prompts: string[] = []
    const exec = async (_command: string, args: string[]) => {
      if (args[0] === 'plugin') return '[]'
      prompts.push(args[1] as string)
      return JSON.stringify({ structured_output: { must: [true], mustNot: [false] } })
    }
    const h = harness({ p1: { input, inputs: 'run', output } }, exec)
    await gradeAll([withClaims], OPTIONS, h.deps)
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('[M0] m')
    const graded = JSON.parse(h.store.get('o/raw/p1.json') as string).graded
    expect(graded.summary).toEqual({ must: [true], mustNot: [false], passed: true })
    // The declared claims are part of the grade fingerprint, so adding them regrades.
    expect(gradeInputs(withClaims, output, ['a'])).not.toBe(gradeInputs(ITEM, output, ['a']))
    // A case without the field makes no judge call and records no summary grade.
    prompts.length = 0
    const plain = harness({ p1: { input, inputs: 'run', output } }, exec)
    await gradeAll([ITEM], OPTIONS, plain.deps)
    expect(prompts).toEqual([])
    expect(JSON.parse(plain.store.get('o/raw/p1.json') as string).graded).not.toHaveProperty(
      'summary',
    )
  })

  it('stages rules into the checker snapshot unless --no-rules', async () => {
    const output = { summary: '', findings: [finding('high')], questions: [], sources: [[]] }
    const exec = async (_command: string, _args: string[], options?: { cwd?: string }) =>
      options?.cwd === undefined
        ? JSON.stringify({ structured_output: { matches: [] } })
        : JSON.stringify({ structured_output: { verdicts: [] } })
    const staged = harness({ p1: { input, inputs: 'run', output } }, exec)
    await gradeAll([ITEM], OPTIONS, staged.deps)
    expect(staged.staged).toEqual([['p1', '/snap/p1']])
    const control = harness({ p1: { input, inputs: 'run', output } }, exec)
    await gradeAll([ITEM], { ...OPTIONS, noRules: true }, control.deps)
    expect(control.prepared).toEqual(['p1'])
    expect(control.staged).toEqual([])
  })

  it('skips missing and failed runs, avoids snapshots with nothing to check, and logs failures', async () => {
    const quiet = { summary: '', findings: [finding('low')], questions: [], sources: [[0]] }
    const strong = { summary: '', findings: [finding('high')], questions: [], sources: [[]] }
    const other = { ...ITEM, id: 'p2' }
    const errored = { ...ITEM, id: 'e1' }
    const missing = { ...ITEM, id: 'm1' }
    const thrower = { ...ITEM, id: 't1' }
    const h = harness(
      {
        p2: { input, inputs: 'run', output: quiet },
        e1: { input, error: 'x' },
        t1: { input, inputs: 'run', output: strong },
      },
      async (_command, _args, options) => {
        if (options?.cwd !== undefined) throw 'check broke'
        return JSON.stringify({ structured_output: { matches: [] } })
      },
    )
    await gradeAll([other, errored, missing], OPTIONS, h.deps)
    expect(h.prepared).toEqual([])
    expect(JSON.parse(h.store.get('o/raw/p2.json') as string).graded.checks).toEqual([null])
    await gradeAll([thrower], OPTIONS, h.deps)
    expect(h.logs).toContain('grade t1 failed: check broke')
    h.deps.exec = async () => {
      throw new Error('judge broke')
    }
    await gradeAll([thrower], OPTIONS, h.deps)
    expect(h.logs).toContain('grade t1 failed: judge broke')
  })
})
