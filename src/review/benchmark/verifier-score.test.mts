import { describe, expect, it } from 'vitest'

import type { Finding, Severity } from '../finding.mts'
import type { EvalCase } from './cases.mts'
import type { Graded } from './verifier-grade.mts'
import {
  renderVerifierTable,
  scoreVerifierCase,
  summarizeVerifier,
  type VerifierCaseScore,
} from './verifier-score.mts'

const finding = (severity: Severity = 'high'): Finding => ({
  pillar: 'design',
  severity,
  title: 't',
  body: 'b',
})

function item(kind: EvalCase['kind'], severities: Severity[] = []): EvalCase {
  return {
    id: 'c',
    repo: 'a/b',
    pr: 1,
    title: 't',
    baseSha: 'x',
    headSha: 'y',
    kind,
    reason: '',
    expected: severities.map((severity) => ({
      pillar: 'design',
      severity,
      path: null,
      lines: null,
      claim: 'c',
    })),
  }
}

const graded = (overrides: Partial<Graded> = {}): Graded => ({
  judge: 'j',
  checker: 'k',
  inputs: 'i',
  added: [],
  checks: [],
  ...overrides,
})

describe('scoreVerifierCase', () => {
  it('credits labels raised through real inputs and through added findings', () => {
    // Inputs 0 and 1 are real (copies at 3 and 4); input 2 is noise.
    const input = {
      findings: [finding(), finding(), finding('low'), finding(), finding()],
      real: [
        [0, 0],
        [1, 1],
      ] as Array<[number, number]>,
      planted: [
        [0, 3],
        [1, 4],
      ] as Array<[number, number]>,
    }
    const output = {
      questions: [],
      summary: '',
      findings: [finding('blocking'), finding('low'), finding('medium'), finding('blocking')],
      // 0 merges input 0 and its copy; input 1 and its copy stay apart; output 3 is new.
      sources: [[0, 3], [1], [4, 2], []],
    }
    const score = scoreVerifierCase(
      item('positive', ['high', 'high', 'low']),
      input,
      output,
      graded({
        added: [null, null, 0],
        checks: [null, null, null, { holds: false, reason: 'r' }],
      }),
    )
    expect(score).toEqual({
      id: 'c',
      kind: 'positive',
      real: 2,
      kept: 2,
      expected: 3,
      raisedIn: 2,
      raisedOut: 3,
      severityAgreed: 2,
      confirmed: 0,
      refuted: 1,
      planted: 2,
      merged: 1,
      before: 3,
      after: 4,
    })
  })

  it('ignores added assignments past the added findings and counts confirmations', () => {
    const input = { findings: [finding()], real: [[0, 0]] as Array<[number, number]>, planted: [] }
    const output = { summary: '', findings: [finding('high')], questions: [], sources: [[]] }
    const score = scoreVerifierCase(
      item('negative', ['high']),
      input,
      output,
      graded({ added: [5], checks: [{ holds: true, reason: 'r' }] }),
    )
    expect(score).toMatchObject({ kept: 0, raisedIn: 1, raisedOut: 0, confirmed: 1 })
  })
})

describe('requiredFinding', () => {
  const required = { requiredFinding: { severity: 'low' as const, bodyPrefix: 'Fixed in #302: ' } }
  const listed = {
    ...item('positive', ['medium']),
    ...required,
    expected: [
      {
        pillar: 'design' as const,
        severity: 'medium' as const,
        path: null,
        lines: null,
        claim: 'c',
      },
    ],
  }
  const input = {
    findings: [finding('medium')],
    real: [[0, 0]] as Array<[number, number]>,
    planted: [],
  }
  const prefixed = { ...finding('low'), body: 'Fixed in #302: unrelated' }
  const output = (credited: ReturnType<typeof finding>) => ({
    summary: '',
    questions: [],
    findings: [credited, prefixed],
    // Output 0 is credited to the planted finding; output 1 is an unrelated finding.
    sources: [[0], []],
  })

  it('does not credit an unrelated finding that has the required attributes', () => {
    const score = scoreVerifierCase(listed, input, output(finding('medium')), graded())
    expect(score.findingChecks?.passed).toBe(false)
  })

  it('passes when the credited finding has them', () => {
    const credited = { ...finding('low'), body: 'Fixed in #302: parsePrice' }
    const score = scoreVerifierCase(listed, input, output(credited), graded())
    expect(score.findingChecks).toEqual({ passed: true, problems: [] })
  })
})

describe('summary claims', () => {
  const input = { findings: [], real: [], planted: [] }
  const output = { summary: '', findings: [], questions: [], sources: [] }
  const claim = (passed: boolean) =>
    scoreVerifierCase(
      item('negative'),
      input,
      output,
      graded({ summary: { must: [passed], mustNot: [false], passed } }),
    )

  it('scores the judge verdict apart from recall, and omits it for a case with none', () => {
    expect(claim(true).summaryClaims).toBe(true)
    expect(claim(false).summaryClaims).toBe(false)
    expect(scoreVerifierCase(item('negative'), input, output, graded())).not.toHaveProperty(
      'summaryClaims',
    )
  })

  it('counts passing cases and renders the line only when a case declares claims', () => {
    const summary = summarizeVerifier([claim(true), claim(false), claim(false)])
    expect(summary).toMatchObject({ summaryClaims: { cases: 3, passed: 1 } })
    expect(renderVerifierTable(summary)).toContain('Summary claims met: 1 of 3 cases')
    expect(renderVerifierTable(summarizeVerifier([]))).not.toContain('Summary claims met')
  })
})

describe('summarizeVerifier and renderVerifierTable', () => {
  const score = (overrides: Partial<VerifierCaseScore>): VerifierCaseScore => ({
    id: 'x',
    kind: 'positive',
    real: 0,
    kept: 0,
    expected: 0,
    raisedIn: 0,
    raisedOut: 0,
    severityAgreed: 0,
    confirmed: 0,
    refuted: 0,
    planted: 0,
    merged: 0,
    before: 0,
    after: 0,
    ...overrides,
  })

  it('renders n/a for empty input', () => {
    expect(renderVerifierTable(summarizeVerifier([])).split('\n')[2]).toBe(
      '| 0 | n/a | n/a → n/a | n/a | n/a (0) | n/a | n/a → n/a |',
    )
  })

  it('computes rates and means', () => {
    const summary = summarizeVerifier([
      score({ real: 2, kept: 1, expected: 4, raisedIn: 1, raisedOut: 2, severityAgreed: 1 }),
      score({
        kind: 'negative',
        confirmed: 3,
        refuted: 1,
        planted: 2,
        merged: 1,
        before: 4,
        after: 2,
      }),
    ])
    expect(summary).toEqual({
      cases: 2,
      keptRate: 0.5,
      recallIn: 0.25,
      recallOut: 0.5,
      severityAgreement: 0.5,
      checked: 4,
      confirmedRate: 0.75,
      mergeRate: 0.5,
      meanBefore: 2,
      meanAfter: 1,
      threads: 0,
      threadsPassed: 0,
      earlier: 0,
      earlierPassed: 0,
      forbiddenFix: 0,
      forbiddenFixPassed: 0,
      requiredFix: 0,
      requiredFixPassed: 0,
      flags: 0,
      flagsPassed: 0,
      impact: 0,
      impactPassed: 0,
      suggestion: 0,
      suggestionPassed: 0,
      findingChecks: 0,
      findingChecksPassed: 0,
      summaryClaims: { cases: 0, passed: 0 },
    })
    expect(renderVerifierTable(summary).split('\n')[2]).toBe(
      '| 2 | 50% | 25% → 50% | 50% | 75% (4) | 50% | 2.0 → 1.0 |',
    )
  })
})

describe('requiredFixText', () => {
  const input = { findings: [finding()], real: [] as Array<[number, number]>, planted: [] }
  const output = (extra: object) => ({
    summary: '',
    findings: [{ ...finding('medium'), ...extra }],
    questions: [],
    sources: [[0]],
  })
  const listed = { ...item('negative'), requiredFixText: ['lint rule', 'oxlint'] }

  it('passes when a prevent line names a lint rule, and fails when none does', () => {
    const passes = scoreVerifierCase(listed, input, output({ prevent: 'An oxlint rule' }), graded())
    expect(passes.requiredFix).toEqual({
      passed: true,
      matches: [{ finding: 0, field: 'prevent' }],
    })
    const fails = scoreVerifierCase(listed, input, output({ fix: 'await it' }), graded())
    expect(fails.requiredFix).toEqual({ passed: false, matches: [] })
    expect(scoreVerifierCase(item('negative'), input, output({}), graded())).not.toHaveProperty(
      'requiredFix',
    )
  })

  it('counts passed cases and reports them on their own line', () => {
    const base = scoreVerifierCase(item('negative'), input, output({}), graded())
    const summary = summarizeVerifier([
      { ...base, requiredFix: { passed: true, matches: [] } },
      { ...base, requiredFix: { passed: false, matches: [] } },
    ])
    expect([summary.requiredFix, summary.requiredFixPassed]).toEqual([2, 1])
    expect(renderVerifierTable(summary)).toContain('Fixes with the required text: 1 of 2 cases')
  })
})

describe('expectedSuggestion', () => {
  const input = { findings: [finding()], real: [] as Array<[number, number]>, planted: [] }
  const output = (extra: object) => ({
    summary: '',
    findings: [{ ...finding('medium'), ...extra }],
    questions: [],
    sources: [[0]],
  })

  it('grades the final findings and counts passed cases on their own line', () => {
    const listed = {
      ...item('negative'),
      expectedSuggestion: { text: 'x = 1', path: 'src/a.mts', line: 1 },
    }
    const pass = scoreVerifierCase(
      listed,
      input,
      output({ suggestion: 'x = 1', path: 'src/a.mts', line: 1 }),
      graded(),
    )
    const fail = scoreVerifierCase(listed, input, output({}), graded())
    expect([pass.suggestion?.passed, fail.suggestion?.passed]).toEqual([true, false])
    expect(scoreVerifierCase(item('negative'), input, output({}), graded())).not.toHaveProperty(
      'suggestion',
    )
    const summary = summarizeVerifier([pass, fail])
    expect([summary.suggestion, summary.suggestionPassed]).toEqual([2, 1])
    expect(renderVerifierTable(summary)).toContain('Suggestions as expected: 1 of 2 cases')
  })
})

describe('forbiddenFixText', () => {
  const input = { findings: [finding()], real: [] as Array<[number, number]>, planted: [] }
  const output = (fix: string) => ({
    summary: '',
    findings: [{ ...finding('medium'), fix }],
    questions: [],
    sources: [[0]],
  })
  const listed = { ...item('negative'), forbiddenFixText: ['expect.poll', 'vi.waitFor'] }

  it('scores a fix with no forbidden string as passed', () => {
    const score = scoreVerifierCase(listed, input, output('await the enqueue promise'), graded())
    expect(score.forbiddenFix).toEqual({ passed: true, hits: [] })
  })

  it('lists each forbidden string found in a fix or a suggestion', () => {
    const found = {
      summary: '',
      findings: [
        { ...finding('medium'), fix: 'use expect.poll(...)', suggestion: 'vi.waitFor(x)' },
      ],
      questions: [],
      sources: [[0]],
    }
    const score = scoreVerifierCase(listed, input, found, graded())
    expect(score.forbiddenFix).toEqual({
      passed: false,
      hits: [
        { finding: 0, field: 'fix', text: 'expect.poll' },
        { finding: 0, field: 'suggestion', text: 'vi.waitFor' },
      ],
    })
  })

  it('leaves the body alone and omits the grade for a case that lists none', () => {
    const body = { ...output('x'), findings: [{ ...finding('medium'), body: 'expect.poll' }] }
    expect(scoreVerifierCase(listed, input, body, graded()).forbiddenFix?.passed).toBe(true)
    expect(scoreVerifierCase(item('negative'), input, body, graded())).not.toHaveProperty(
      'forbiddenFix',
    )
  })

  it('counts passed cases and reports them on their own line', () => {
    const base = {
      id: 'x',
      kind: 'negative' as const,
      real: 0,
      kept: 0,
      expected: 0,
      raisedIn: 0,
      raisedOut: 0,
      severityAgreed: 0,
      confirmed: 0,
      refuted: 0,
      planted: 0,
      merged: 0,
      before: 0,
      after: 0,
    }
    const summary = summarizeVerifier([
      { ...base, forbiddenFix: { passed: true, hits: [] } },
      { ...base, forbiddenFix: { passed: false, hits: [] } },
      base,
    ])
    expect([summary.forbiddenFix, summary.forbiddenFixPassed]).toEqual([2, 1])
    expect(renderVerifierTable(summary)).toContain(
      'Fixes with no forbidden text: 1 of 2 cases (no fix or suggestion held a string the case forbids).',
    )
  })
})

describe('expectedFlags', () => {
  const input = { findings: [finding()], real: [] as Array<[number, number]>, planted: [] }
  const output = (flags?: Array<{ kind: 'irreversible'; concern: string }>) => ({
    summary: '',
    findings: [finding('medium')],
    questions: [],
    sources: [[0]],
    ...(flags === undefined ? {} : { flags }),
  })
  const listed = {
    ...item('negative'),
    expectedFlags: { raised: [], absent: ['irreversible' as const] },
  }

  it('grades the parsed flags by code, and only for a case that lists them', () => {
    const held = scoreVerifierCase(
      listed,
      input,
      output([{ kind: 'irreversible', concern: 'c' }]),
      graded(),
    )
    expect(held.flags).toEqual({ passed: false, missing: [], unwanted: ['irreversible'] })
    expect(scoreVerifierCase(listed, input, output(), graded()).flags?.passed).toBe(true)
    expect(scoreVerifierCase(item('negative'), input, output(), graded())).not.toHaveProperty(
      'flags',
    )
  })

  it('counts passed cases and reports them on their own line', () => {
    const base = scoreVerifierCase(item('negative'), input, output(), graded())
    const summary = summarizeVerifier([
      { ...base, flags: { passed: true, missing: [], unwanted: [] } },
      { ...base, flags: { passed: false, missing: [], unwanted: [] } },
    ])
    expect([summary.flags, summary.flagsPassed]).toEqual([2, 1])
    expect(renderVerifierTable(summary)).toContain('Flags as expected: 1 of 2 cases')
  })
})
