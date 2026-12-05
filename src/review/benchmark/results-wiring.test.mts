import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { parseResults } from './results-record.mts'
import { recordVerifierRun, verifierCounts, type VerifierRow } from './results-verifier.mts'
import { experimentReason } from './results-write.mts'
import type { VerifierCaseScore } from './verifier-score.mts'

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
      ? [{ pillar: 'security', severity: 'high', path: 'src/a.ts', lines: [5, 6], claim: 'c' }]
      : [],
  ...(kind === 'positive' ? { expectedVerdict: 'Comment' } : {}),
})

const HIT = {
  pillar: 'security',
  severity: 'high',
  title: 'T',
  body: 'B',
  path: 'src/a.ts',
  line: 5,
}

function setup(raw: Record<string, unknown>, record?: string) {
  const files = new Map<string, string>([
    ['cases.json', JSON.stringify([caseJson('p1', 'positive'), caseJson('n1', 'negative')])],
    ...Object.entries(raw).map(([id, value]): [string, string] => [
      `out/raw/security/${id}.json`,
      JSON.stringify(value),
    ]),
    ...(record === undefined ? [] : [['results.json', record] as [string, string]]),
  ])
  const logs: string[] = []
  const deps = {
    exec: vi.fn(async () => 'abc1234\n'),
    readFile: (path: string) => files.get(path) ?? '',
    writeFile: (path: string, text: string) => void files.set(path, text),
    exists: (path: string) => files.has(path),
    log: (line: string) => void logs.push(line),
  } as unknown as PillarBenchDeps
  return { files, logs, deps }
}

const args = (...more: string[]) => [
  '--cases',
  'cases.json',
  '--out',
  'out',
  '--score-only',
  '--pillar',
  'security',
  '--record',
  'results.json',
  ...more,
]

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-04T23:30:00Z'))
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('bench --record', () => {
  it('records each case with the date, commit, model and verdict passes', async () => {
    const { files, deps } = setup({ p1: { findings: [HIT] }, n1: { findings: [] } })
    await runReviewBenchCli(args(), deps)
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(record.cases.p1?.security?.['with-skills']).toEqual({
      attempts: 1,
      passed: 1,
      total: 1,
      date: '2026-12-04',
      commit: 'abc1234',
      model: 'sonnet',
      verdict: { passed: 1, total: 1 },
      runs: { out: { attempts: 1, passed: 1, total: 1, verdict: { passed: 1, total: 1 } } },
    })
    expect(record.cases.n1?.security?.['with-skills']).toMatchObject({ passed: 1, total: 1 })
  })

  it('records the control as its own arm and a false alarm as a miss', async () => {
    const { files, deps } = setup({ p1: { findings: [] }, n1: { findings: [HIT] } })
    await runReviewBenchCli(args('--no-rules'), deps)
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(record.cases.p1?.security?.['no-rules']).toMatchObject({ passed: 0, total: 1 })
    expect(record.cases.n1?.security?.['no-rules']).toMatchObject({ passed: 0, total: 1 })
  })

  it('does not let an experiment row overwrite a normal one', async () => {
    const { files, logs, deps } = setup({ p1: { findings: [HIT] }, n1: { findings: [] } })
    await runReviewBenchCli(args(), deps)
    const normal = files.get('results.json')
    files.set('out/raw/security/p1.json', JSON.stringify({ findings: [], effort: 'high' }))
    files.set('out/raw/security/n1.json', JSON.stringify({ findings: [], effort: 'high' }))
    await runReviewBenchCli(args(), deps)
    expect(files.get('results.json')).toBe(normal)
    expect(logs.some((line) => line.includes('skipped security, an experiment (effort'))).toBe(true)
    await runReviewBenchCli(args('--model', 'haiku'), deps)
    expect(files.get('results.json')).toBe(normal)
  })

  it('stops on a malformed record before reading any case', async () => {
    const { files, deps } = setup(
      {},
      '{"version":1,"cases":{"p1":{"security":{"with-skills":{}}}}}',
    )
    await expect(runReviewBenchCli(args(), deps)).rejects.toThrow(
      'results.json: cases.p1.security.with-skills.attempts',
    )
    expect(files.get('results.json')).toContain('"version":1')
  })

  it('writes nothing when no case was run', async () => {
    const { files, logs, deps } = setup({})
    await runReviewBenchCli(args(), deps)
    expect(files.has('results.json')).toBe(false)
    expect(logs.some((line) => line.includes('nothing measured'))).toBe(true)
  })
})

describe('bench-verifier --record', () => {
  const score = (over: Partial<VerifierCaseScore>) =>
    ({ id: 'p1', expected: 2, raisedOut: 1, after: 3, ...over }) as VerifierCaseScore
  const row = (over: Partial<VerifierCaseScore>, harness?: string): VerifierRow => ({
    score: score(over),
    verdict: { expected: ['Comment'], computed: 'Comment', passed: true },
    harness,
  })

  it('counts raised problems, or no output finding for a negative case', () => {
    expect(verifierCounts(row({}))).toEqual({
      attempts: 1,
      passed: 1,
      total: 2,
      verdict: { passed: 1, total: 1 },
    })
    expect(verifierCounts(row({ expected: 0, after: 0 })).passed).toBe(1)
    expect(verifierCounts(row({ expected: 0, after: 1 })).passed).toBe(0)
  })

  it('records the verifier arm, and skips another harness', async () => {
    const { files, logs, deps } = setup({})
    const options = { out: 'v-out', model: 'sonnet', judge: 'opus', noRules: true }
    await recordVerifierRun('results.json', [row({})], options, deps)
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(record.cases.p1?.verifier?.['no-rules']).toMatchObject({
      judge: 'opus',
      passed: 1,
      total: 2,
    })
    const before = files.get('results.json')
    await recordVerifierRun('results.json', [row({}, 'codex')], options, deps)
    await recordVerifierRun('results.json', [row({})], { ...options, harness: 'codex' }, deps)
    expect(files.get('results.json')).toBe(before)
    expect(logs.filter((line) => line.includes('skipped verifier'))).toHaveLength(2)
  })
})

describe('experimentReason', () => {
  it('names every set flag and a model other than the default', () => {
    expect(experimentReason({ shell: undefined, effort: null, rounds: false }, 'sonnet')).toBe(
      undefined,
    )
    expect(experimentReason({ shell: ['git grep'], rounds: 2 }, 'opus')).toBe(
      'shell, rounds, model opus',
    )
  })
})
