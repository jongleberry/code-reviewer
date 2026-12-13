import { describe, expect, it } from 'vitest'

import { ReviewError, type Finding, type Severity } from '../finding.mts'
import { parseEvalCases } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import {
  gradeVerdict,
  parseExpectedVerdict,
  renderVerdicts,
  summarizeVerdicts,
} from './expected-verdict.mts'
import { scoreAll } from './score-all.mts'
import { gradeInputs } from './verifier-grade.mts'
import { scoreAll as scoreVerifier } from './verifier-summary.mts'

const finding = (severity: Severity): Finding => ({
  pillar: 'design',
  severity,
  title: 't',
  body: 'b',
  path: 'a.ts',
  line: 1,
})

describe('parseExpectedVerdict', () => {
  it('is absent without the field and reads a name or a list', () => {
    expect(parseExpectedVerdict(undefined, 'c')).toEqual({})
    expect(parseExpectedVerdict('Request Changes', 'c')).toEqual({
      expectedVerdict: ['Request Changes'],
    })
    expect(parseExpectedVerdict(['Comment', 'Request Changes'], 'c')).toEqual({
      expectedVerdict: ['Comment', 'Request Changes'],
    })
  })

  it.each([['block'], [[]], [['Approve', 'Approve']], [3], [null]])('rejects %j', (value) => {
    expect(() => parseExpectedVerdict(value, 'cases[2]')).toThrow(ReviewError)
    expect(() => parseExpectedVerdict(value, 'cases[2]')).toThrow('cases[2]: expectedVerdict must')
  })
})

describe('gradeVerdict', () => {
  const must = { expectedVerdict: ['Request Changes' as const] }

  it('fails a blocking expectation on Approve and passes on Request Changes', () => {
    expect(gradeVerdict(must, [finding('medium')])).toMatchObject({
      computed: 'Approve',
      passed: false,
    })
    expect(gradeVerdict(must, [finding('blocking')])).toMatchObject({ passed: true })
  })

  it('accepts any listed verdict, counts questions, and ignores pre-existing findings', () => {
    const accepted = { expectedVerdict: ['Comment' as const, 'Request Changes' as const] }
    expect(gradeVerdict(accepted, [finding('high')])?.passed).toBe(false)
    const question = { question: 'q', askOf: 'author', why: 'w' } as const
    expect(gradeVerdict(accepted, [], [question])?.computed).toBe('Comment')
    expect(gradeVerdict(must, [{ ...finding('blocking'), preExisting: true }])?.passed).toBe(false)
  })

  it('reports nothing for a case without the field', () => {
    expect(gradeVerdict({}, [finding('blocking')])).toBeUndefined()
    expect(summarizeVerdicts([undefined, undefined])).toBeUndefined()
    expect(renderVerdicts(undefined)).toEqual([])
  })
})

const base = { repo: 'a/b', pr: 1, title: 't', baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40) }
const expected = [{ pillar: 'design', severity: 'high', path: 'a.ts', lines: null, claim: 'c' }]
const withVerdict = parseEvalCases([
  { ...base, id: 'with', kind: 'positive', expected, expectedVerdict: 'Request Changes' },
])
const without = parseEvalCases([{ ...base, id: 'plain', kind: 'positive', expected }])

function deps(files: Record<string, string>): BenchDeps {
  const written = new Map<string, string>()
  return {
    exec: async () => '',
    readFile: (path) => written.get(path) ?? files[path] ?? '',
    writeFile: (path, text) => void written.set(path, text),
    exists: (path) => path in files,
    log: () => undefined,
    prepare: async () => ({ dir: '', diff: '', body: '' }),
  }
}

describe('bench summary', () => {
  const options = {
    out: 'out',
    prompts: '',
    model: 'm',
    maxTurns: 1,
    jobs: 1,
    scoreOnly: true,
    judge: undefined,
    noRules: false,
    select: false,
  }
  const raw = (severity: Severity) => JSON.stringify({ findings: [finding(severity)] })

  it('fails on Approve-level findings, apart from recall, and writes it to summary.json', () => {
    const d = deps({ 'out/raw/design/with.json': raw('high') })
    const markdown = scoreAll(withVerdict, ['design'], options, d)
    expect(markdown).toContain('Verdict as expected (design): 0 of 1')
    expect(JSON.parse(d.readFile('out/summary.json'))[0].summary.verdict).toEqual({
      cases: 1,
      passed: 0,
    })
  })

  it('passes on a blocking finding and adds nothing for a case without the field', () => {
    const met = scoreAll(
      withVerdict,
      ['design'],
      options,
      deps({ 'out/raw/design/with.json': raw('blocking') }),
    )
    expect(met).toContain('Verdict as expected (design): 1 of 1')
    const d = deps({ 'out/raw/design/plain.json': raw('blocking') })
    expect(scoreAll(without, ['design'], options, d)).not.toContain('Verdict as expected')
    expect(JSON.parse(d.readFile('out/summary.json'))[0].summary).not.toHaveProperty('verdict')
  })
})

describe('bench-verifier summary', () => {
  const run = (cases: typeof withVerdict, severity: Severity) => {
    const output = { summary: 's', findings: [finding(severity)], questions: [], sources: [] }
    const item = cases[0]!
    const d = deps({
      [`out/raw/${item.id}.json`]: JSON.stringify({
        output,
        input: { findings: [], real: [], planted: [] },
        graded: {
          judge: 'j',
          checker: 'k',
          inputs: gradeInputs(item, output, ['j', 'k']),
          added: [],
          checks: [],
        },
      }),
    })
    const markdown = scoreVerifier(cases, { out: 'out', judge: 'j', checker: 'k' }, d)
    return { markdown, saved: JSON.parse(d.readFile('out/summary.json')) }
  }

  it('derives the verdict from the verifier output', () => {
    const missed = run(withVerdict, 'high')
    expect(missed.markdown).toContain('Verdict as expected: 0 of 1')
    expect(missed.saved.verdict).toEqual({ cases: 1, passed: 0 })
    expect(run(withVerdict, 'blocking').markdown).toContain('Verdict as expected: 1 of 1')
  })

  it('adds nothing for a case without the field', () => {
    const plain = run(without, 'blocking')
    expect(plain.markdown).not.toContain('Verdict as expected')
    expect(plain.saved).not.toHaveProperty('verdict')
  })
})
