import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { pillarCounts } from './results-pillar.mts'
import { parseResults } from './results-record.mts'
import {
  recordVerifierRun,
  stampResumed,
  verifierCounts,
  type VerifierRow,
} from './results-verifier.mts'
import { experimentReason, recordRuns, type PendingRun, type RecordDeps } from './results-write.mts'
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
      ? [{ pillar: 'history', severity: 'high', path: 'src/a.ts', lines: [5, 6], claim: 'c' }]
      : [],
  ...(kind === 'positive' ? { expectedVerdict: 'Approve' } : {}),
})

const SAVED = { model: 'sonnet', skillTool: true }
const HIT = {
  pillar: 'history',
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
      `out/raw/history/${id}.json`,
      JSON.stringify(value),
    ]),
    ...(record === undefined ? [] : [['results.json', record] as [string, string]]),
  ])
  const logs: string[] = []
  const deps = {
    exec: vi.fn(async () => 'abc1234\n'),
    rename: (from: string, to: string) => {
      files.set(to, files.get(from) ?? '')
      files.delete(from)
    },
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
  'history',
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
  const normal = () => ({
    p1: { findings: [HIT], ...SAVED },
    n1: { findings: [], ...SAVED },
  })

  it('records a missed verdict separately from a matched finding', () => {
    expect(
      pillarCounts({
        expected: 1,
        matched: 1,
        falseAlarms: 0,
        verdict: { expected: ['Request Changes'], computed: 'Approve', passed: false },
      }),
    ).toMatchObject({ passed: 1, verdict: { passed: 0, total: 1 } })
  })

  it('records each case with the date, commit, model and verdict passes', async () => {
    const { files, deps } = setup(normal())
    await runReviewBenchCli(args(), deps)
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(record.cases.p1?.history?.['with-skills']).toEqual({
      attempts: 1,
      passed: 1,
      total: 1,
      date: '2026-12-04',
      commit: 'abc1234',
      model: 'sonnet',
      verdict: { passed: 1, total: 1 },
      runs: { out: { attempts: 1, passed: 1, total: 1, verdict: { passed: 1, total: 1 } } },
    })
    expect(record.cases.n1?.history?.['with-skills']).toMatchObject({ passed: 1, total: 1 })
    expect([...files.keys()].some((name) => name.endsWith('.tmp'))).toBe(false)
  })

  it('takes the arm from the saved results, not from the flags', async () => {
    const control = { model: 'sonnet', skillTool: false }
    const { files, deps } = setup({
      p1: { findings: [], ...control },
      n1: { findings: [HIT], ...control },
    })
    await runReviewBenchCli(args(), deps)
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(record.cases.p1?.history?.['no-rules']).toMatchObject({ passed: 0, total: 1 })
    expect(record.cases.n1?.history?.['no-rules']).toMatchObject({ passed: 0, total: 1 })
    expect(record.cases.p1?.history?.['with-skills']).toBeUndefined()
  })

  it('names the selection arms', async () => {
    const chosen = { ...SAVED, selected: ['x:y'] }
    const one = setup({ p1: { findings: [HIT], ...chosen }, n1: { findings: [], ...chosen } })
    await runReviewBenchCli(args(), one.deps)
    expect(one.files.get('results.json')).toContain('"with-skills-select"')
    const all = setup({
      p1: { findings: [HIT], ...chosen, selectAll: true },
      n1: { findings: [], ...chosen, selectAll: true },
    })
    await runReviewBenchCli(args(), all.deps)
    expect(all.files.get('results.json')).toContain('"with-skills-select-all"')
  })

  it('does not let a saved experiment overwrite a normal row, even without its flags', async () => {
    const { files, logs, deps } = setup(normal())
    await runReviewBenchCli(args(), deps)
    const before = files.get('results.json')
    const experiment = (extra: Record<string, unknown>) => {
      files.set('out/raw/history/p1.json', JSON.stringify({ findings: [], ...SAVED, ...extra }))
      files.set('out/raw/history/n1.json', JSON.stringify({ findings: [], ...SAVED, ...extra }))
    }
    experiment({ effort: 'high' })
    await runReviewBenchCli(args(), deps)
    experiment({ model: 'opus' })
    await runReviewBenchCli(args(), deps)
    experiment({ harness: 'codex' })
    await runReviewBenchCli(args(), deps)
    expect(files.get('results.json')).toBe(before)
    expect(logs.filter((line) => line.includes('an experiment'))).toHaveLength(3)
    expect(logs.some((line) => line.includes('model opus'))).toBe(true)
  })

  it('skips a saved loads-only run even when re-scored without the flag', async () => {
    const loads = { ...SAVED, loadsOnly: true }
    const { files, logs, deps } = setup({
      p1: { findings: [HIT], ...loads },
      n1: { findings: [], ...loads },
    })
    await runReviewBenchCli(args(), deps)
    expect(files.has('results.json')).toBe(false)
    expect(logs.some((line) => line.includes('skipped history, an experiment (loads-only'))).toBe(
      true,
    )
  })

  it('refuses saved results that do not record their model or arm, or mix them', async () => {
    const old = setup({ p1: { findings: [HIT] }, n1: { findings: [], skillTool: true } })
    await runReviewBenchCli(args(), old.deps)
    expect(old.logs).toContain('record: skipped history, the saved results do not record model')
    const mixed = setup({
      p1: { findings: [HIT], ...SAVED },
      n1: { findings: [], model: 'sonnet', skillTool: false },
    })
    await runReviewBenchCli(args(), mixed.deps)
    expect(mixed.logs).toContain('record: skipped history, the saved results mix models or arms')
    expect(old.files.has('results.json')).toBe(false)
    expect(mixed.files.has('results.json')).toBe(false)
  })

  it('stops on a malformed record before reading any case', async () => {
    const { files, deps } = setup({}, '{"version":1,"cases":{"p1":{"history":{"with-skills":{}}}}}')
    await expect(runReviewBenchCli(args(), deps)).rejects.toThrow(
      'results.json: cases.p1.history.with-skills.attempts',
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

describe('recordRuns', () => {
  const pending = (caseId: string, out: string): PendingRun => ({
    step: 'design',
    arm: 'with-skills',
    out,
    model: 'sonnet',
    rows: [{ caseId, attempts: 1, passed: 1, total: 1 }],
  })

  it('keeps both results when two commands record into one file at once', async () => {
    vi.useRealTimers()
    const files = new Map<string, string>()
    const deps: RecordDeps = {
      // The commit lookup is slow, as a real `git` call is.
      exec: async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        return 'abc1234\n'
      },
      readFile: (path) => files.get(path) ?? '',
      writeFile: (path, text) => void files.set(path, text),
      exists: (path) => files.has(path),
      rename: (from, to) => {
        files.set(to, files.get(from) ?? '')
        files.delete(from)
      },
      log: () => {},
    }
    await Promise.all([
      recordRuns('r.json', [pending('a', 'o1')], deps),
      recordRuns('r.json', [pending('b', 'o2')], deps),
    ])
    const record = parseResults(files.get('r.json') ?? '', 'r.json')
    expect(Object.keys(record.cases).toSorted()).toEqual(['a', 'b'])
    expect([...files.keys()]).toEqual(['r.json'])
  })

  it('writes the file directly when the deps cannot rename', async () => {
    const files = new Map<string, string>()
    await recordRuns('r.json', [pending('a', 'o1')], {
      exec: async () => 'abc1234',
      readFile: (path) => files.get(path) ?? '',
      writeFile: (path, text) => void files.set(path, text),
      exists: (path) => files.has(path),
      log: () => {},
    })
    expect([...files.keys()]).toEqual(['r.json'])
  })
})

describe('bench-verifier --record', () => {
  const row = (
    over: Partial<Omit<VerifierRow, 'score'>> & { score?: Partial<VerifierCaseScore> } = {},
  ): VerifierRow => {
    const { score, ...rest } = over
    return {
      score: { id: 'p1', expected: 2, raisedOut: 1, after: 3, ...score } as VerifierCaseScore,
      verdict: { expected: ['Comment'], computed: 'Comment', passed: true },
      harness: undefined,
      model: 'sonnet',
      noRules: false,
      ...rest,
    }
  }
  const options = { out: 'v-out', judge: 'opus' }

  it('counts raised problems, or no output finding for a negative case', () => {
    expect(verifierCounts(row())).toEqual({
      attempts: 1,
      passed: 1,
      total: 2,
      verdict: { passed: 1, total: 1 },
    })
    expect(verifierCounts(row({ score: { expected: 0, after: 0 } })).passed).toBe(1)
    expect(verifierCounts(row({ score: { expected: 0, after: 1 } })).passed).toBe(0)
    expect(verifierCounts({ ...row(), verdict: undefined })).not.toHaveProperty('verdict')
    const missed = { expected: ['Approve' as const], computed: 'Comment' as const, passed: false }
    expect(verifierCounts({ ...row(), verdict: missed }).verdict).toEqual({ passed: 0, total: 1 })
  })

  it('counts the summary claims apart from a planted finding the verifier rightly kept', () => {
    const met = { must: [true], mustNot: [false], passed: true }
    const kept = row({ score: { expected: 0, after: 1 }, summary: met })
    expect(verifierCounts(kept)).toMatchObject({ passed: 0, summary: { passed: 1, total: 1 } })
    const unmet = { ...met, passed: false }
    expect(verifierCounts(row({ summary: unmet })).summary).toEqual({ passed: 0, total: 1 })
    expect(verifierCounts(row())).not.toHaveProperty('summary')
    expect(verifierCounts(row())).not.toHaveProperty('flags')
    const flagged = row({ score: { flags: { passed: true, missing: [], unwanted: [] } } })
    expect(verifierCounts(flagged).flags).toEqual({ passed: 1, total: 1 })
    const wrong = row({ score: { flags: { passed: false, missing: ['design'], unwanted: [] } } })
    expect(verifierCounts(wrong).flags).toEqual({ passed: 0, total: 1 })
    expect(verifierCounts(row())).not.toHaveProperty('impact')
    const kind = row({ score: { impact: { passed: true, expected: ['ordinary'] } } })
    expect(verifierCounts(kind).impact).toEqual({ passed: 1, total: 1 })
  })

  it('counts earlier-finding verdicts, suggestion and fix-text grades apart from new findings', () => {
    const plain = verifierCounts(row())
    for (const key of ['threads', 'suggestion', 'forbiddenFix', 'requiredFix'])
      expect(plain).not.toHaveProperty(key)
    const earlier = [
      { id: 'a', expect: 'open', verdict: 'open', passed: true },
      { id: 'b', expect: 'fixed', verdict: 'open', passed: false },
      { id: 'c', expect: 'open', verdict: 'open', passed: true },
    ]
    const counts = verifierCounts(
      row({
        score: {
          expected: 0,
          after: 1,
          earlier,
          suggestion: { passed: false, problems: ['x'] },
          forbiddenFix: { passed: true, found: [] },
          requiredFix: { passed: false },
        },
      } as never),
    )
    expect(counts).toMatchObject({
      passed: 0,
      threads: { passed: 2, total: 3 },
      suggestion: { passed: 0, total: 1 },
      forbiddenFix: { passed: 1, total: 1 },
      requiredFix: { passed: 0, total: 1 },
    })
    expect(verifierCounts(row({ score: { earlier: [] } }))).not.toHaveProperty('threads')
  })

  it('records the model and arm the saved results name', async () => {
    const { files, deps } = setup({})
    await recordVerifierRun('results.json', [row({ noRules: true })], options, deps)
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(record.cases.p1?.verifier?.['no-rules']).toMatchObject({
      judge: 'opus',
      model: 'sonnet',
      passed: 1,
      total: 2,
    })
    await recordVerifierRun('results.json', [row({ score: { id: 'p2' } })], options, deps)
    expect(files.get('results.json')).toContain('"with-skills"')
  })

  it('records only the cases the run verified, and says what it left out', async () => {
    const { files, logs, deps } = setup({})
    const rows = [row(), row({ score: { id: 'old' } })]
    await recordVerifierRun('results.json', rows, options, deps, ['p1'])
    const record = parseResults(files.get('results.json') ?? '', 'results.json')
    expect(Object.keys(record.cases)).toEqual(['p1'])
    expect(logs).toContain('record: 1 saved result(s) this run did not verify skipped')
    await recordVerifierRun('results.json', rows, options, deps, ['p1', 'old'])
    await recordVerifierRun('results.json', rows, options, deps, [])
    expect(logs).toContain('record: nothing measured, results.json unchanged')
  })

  it('says that --score-only records what the directory holds', async () => {
    const { logs, deps } = setup({})
    await recordVerifierRun('results.json', [row()], options, deps)
    expect(logs).toContain('record: 1 saved result(s) in v-out')
  })

  it('refuses results without a model or arm, or with a mix', async () => {
    const { files, logs, deps } = setup({})
    await recordVerifierRun(
      'results.json',
      [row({ model: undefined, noRules: undefined })],
      options,
      deps,
    )
    expect(logs).toContain(
      'record: skipped verifier, the saved results do not record model and noRules',
    )
    await recordVerifierRun(
      'results.json',
      [row(), row({ score: { id: 'p2' }, noRules: true })],
      options,
      deps,
    )
    expect(logs).toContain('record: skipped verifier, the saved results mix models or arms')
    expect(files.has('results.json')).toBe(false)
  })

  it('skips another harness or model, whatever the current flags', async () => {
    const { files, logs, deps } = setup({})
    await recordVerifierRun('results.json', [row({ harness: 'codex' })], options, deps)
    await recordVerifierRun('results.json', [row({ model: 'opus' })], options, deps)
    expect(files.has('results.json')).toBe(false)
    expect(logs.filter((line) => line.includes('skipped verifier, an experiment'))).toHaveLength(2)
  })
})

describe('stampResumed', () => {
  const saved = { output: {}, inputs: 'x' } as unknown as Parameters<typeof stampResumed>[1]
  const options = { out: 'o', model: 'sonnet', noRules: false, record: true }
  const calls = () => {
    const written: Array<[string, string]> = []
    const renamed: Array<[string, string]> = []
    const logs: string[] = []
    return {
      written,
      renamed,
      logs,
      deps: {
        writeFile: (path: string, text: string) => void written.push([path, text]),
        rename: (from: string, to: string) => void renamed.push([from, to]),
        log: (line: string) => void logs.push(line),
      },
    }
  }

  it('leaves a saved output alone without --record, or when it already has a model', () => {
    const one = calls()
    stampResumed('p1', saved, { ...options, record: false }, one.deps)
    stampResumed('p1', { ...saved, model: 'sonnet' } as typeof saved, options, one.deps)
    expect(one.written).toEqual([])
  })

  it('writes through a temporary file and a rename', () => {
    const one = calls()
    stampResumed('p1', saved, options, one.deps)
    expect(one.written.map(([path]) => path)).toEqual(['o/raw/p1.json.tmp'])
    expect(one.renamed).toEqual([['o/raw/p1.json.tmp', 'o/raw/p1.json']])
    expect(one.written[0]?.[1]).toContain('"model": "sonnet"')
  })

  it('keeps the saved output and logs when the update fails', () => {
    const one = calls()
    const failing = {
      ...one.deps,
      rename: () => {
        throw new Error('disk full')
      },
    }
    stampResumed('p1', saved, options, failing)
    expect(one.logs).toEqual(['record: could not stamp p1, left as saved: disk full'])
  })

  it('writes directly when the deps cannot rename', () => {
    const one = calls()
    stampResumed('p1', saved, options, { writeFile: one.deps.writeFile, log: one.deps.log })
    expect(one.written.map(([path]) => path)).toEqual(['o/raw/p1.json'])
  })
})

describe('experimentReason', () => {
  it('names every set flag and a model other than the default', () => {
    expect(experimentReason({ shell: undefined, effort: null, excerpts: false }, 'sonnet')).toBe(
      undefined,
    )
    expect(experimentReason({ shell: ['git grep'], effort: 'high' }, 'opus')).toBe(
      'shell, effort, model opus',
    )
  })
})
