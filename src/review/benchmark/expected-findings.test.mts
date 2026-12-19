import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import {
  gradeFindingChecks,
  parseFindingChecks,
  renderFindingChecks,
  summarizeFindingChecks,
} from './expected-findings.mts'
import { readCaseResult } from './case-result.mts'
import { gradeFixText, renderFixText, summarizeFixText } from './fix-text-fields.mts'
import { pillarCounts } from './results-pillar.mts'
import { scoreCase, summarizePillar } from './score.mts'
import { verifierCounts } from './results-verifier.mts'
import type { VerifierCaseScore } from './verifier-score.mts'

const finding = (extra: object = {}) => ({
  pillar: 'correctness' as const,
  severity: 'high' as const,
  title: 't',
  body: 'b',
  ...extra,
})

describe('parseFindingChecks', () => {
  it('reads both checks, or neither', () => {
    expect(parseFindingChecks({}, 'c')).toEqual({})
    expect(
      parseFindingChecks(
        {
          requiredFinding: { severity: 'low', bodyPrefix: 'Fixed in #3: ' },
          forbiddenPaths: ['a'],
        },
        'c',
      ),
    ).toEqual({
      requiredFinding: { severity: 'low', bodyPrefix: 'Fixed in #3: ' },
      forbiddenPaths: ['a'],
    })
    expect(parseFindingChecks({ requiredFinding: { severity: 'low' } }, 'c')).toEqual({
      requiredFinding: { severity: 'low' },
    })
    expect(parseFindingChecks({ requiredFinding: { bodyPrefix: 'x' } }, 'c')).toEqual({
      requiredFinding: { bodyPrefix: 'x' },
    })
    expect(
      parseFindingChecks({ requiredFinding: { severity: 'low', pillar: 'rules' } }, 'c'),
    ).toEqual({ requiredFinding: { severity: 'low', pillar: 'rules' } })
  })

  it.each([
    [{ requiredFinding: null }],
    [{ requiredFinding: {} }],
    [{ requiredFinding: { severity: 'huge' } }],
    [{ requiredFinding: { bodyPrefix: '' } }],
    [{ requiredFinding: { bodyPrefix: 3 } }],
    [{ requiredFinding: { severity: 'low', pillar: 'nope' } }],
    [{ forbiddenPaths: [] }],
    [{ forbiddenPaths: [''] }],
    [{ forbiddenPaths: 'a' }],
  ])('rejects %j', (raw) => {
    expect(() => parseFindingChecks(raw, 'cases[0]')).toThrow(ReviewError)
    expect(() => parseFindingChecks(raw, 'cases[0]')).toThrow(
      /cases\[0\]: (requiredFinding|forbiddenPaths)/u,
    )
  })
})

describe('gradeFindingChecks', () => {
  const required = { requiredFinding: { severity: 'low' as const, bodyPrefix: 'Fixed in #302: ' } }

  it('grades nothing for a case with no check', () => {
    expect(gradeFindingChecks({}, [finding()])).toBeUndefined()
  })

  it('needs one finding with both the severity and the body prefix', () => {
    const ok = finding({ severity: 'low', body: 'Fixed in #302: parsePrice' })
    expect(gradeFindingChecks(required, [ok])).toEqual({ passed: true, problems: [] })
    const wrongSeverity = finding({ severity: 'medium', body: 'Fixed in #302: x' })
    const wrongPrefix = finding({ severity: 'low', body: 'parsePrice is fixed in #302: x' })
    expect(gradeFindingChecks(required, [wrongSeverity, wrongPrefix])?.passed).toBe(false)
    expect(gradeFindingChecks(required, [])?.problems[0]).toContain('"Fixed in #302: "')
  })

  it('checks only what the case states', () => {
    expect(
      gradeFindingChecks({ requiredFinding: { severity: 'low' } }, [finding({ severity: 'low' })])
        ?.passed,
    ).toBe(true)
    expect(
      gradeFindingChecks({ requiredFinding: { bodyPrefix: 'Fixed' } }, [
        finding({ body: 'Fixed x' }),
      ])?.passed,
    ).toBe(true)
  })

  it('fails a finding on a forbidden path at any severity, however the path is written', () => {
    const forbidden = { forbiddenPaths: ['src/money.mts'] }
    expect(
      gradeFindingChecks(forbidden, [finding({ path: 'src/invoice.mts' }), finding()])?.passed,
    ).toBe(true)
    for (const severity of ['low', 'high'] as const)
      expect(
        gradeFindingChecks(forbidden, [finding({ severity, path: './src/money.mts' })])?.problems,
      ).toEqual([`a ${severity} finding is on ./src/money.mts`])
  })
})

describe('summary, record and fix-text wiring', () => {
  it('counts and renders cases that state a check', () => {
    expect(summarizeFindingChecks([undefined])).toBeUndefined()
    const summary = summarizeFindingChecks([
      { passed: true, problems: [] },
      { passed: false, problems: ['x'] },
      undefined,
    ])
    expect(summary).toEqual({ cases: 2, passed: 1 })
    expect(renderFindingChecks(undefined)).toEqual([])
    expect(renderFindingChecks(summary, ' (correctness)').join('\n')).toContain(
      'Findings as claimed (correctness): 1 of 2 cases',
    )
  })

  it('reaches the verifier summary and its record', () => {
    const bad = gradeFixText({ forbiddenPaths: ['a.mts'] }, [finding({ path: 'a.mts' })], undefined)
    expect(bad.findingChecks?.passed).toBe(false)
    const summary = summarizeFixText([bad, gradeFixText(required(), [finding()], undefined)])
    expect([summary.findingChecks, summary.findingChecksPassed]).toEqual([2, 0])
    expect(renderFixText(summary).join('\n')).toContain('Findings as claimed: 0 of 2 cases')
    const row = {
      score: { id: 'v', expected: 1, raisedOut: 1, after: 1, ...bad } as VerifierCaseScore,
    }
    expect(
      verifierCounts({ ...row, verdict: undefined, harness: undefined, model: 'm', noRules: true }),
    ).toMatchObject({ passed: 1, findingChecks: { passed: 0, total: 1 } })
  })

  it('reaches the pillar score, summary and record', () => {
    const item = { id: 'c', kind: 'positive', expected: [], forbiddenPaths: ['a.mts'] } as never
    const score = scoreCase(item, 'correctness', [])
    expect(
      summarizePillar('correctness', [{ ...score, findingChecks: { passed: false, problems: [] } }])
        .findingChecks,
    ).toEqual({ cases: 1, passed: 0 })
    expect(summarizePillar('correctness', [score])).not.toHaveProperty('findingChecks')
    const counts = pillarCounts({
      expected: 1,
      matched: 1,
      falseAlarms: 0,
      findingChecks: { passed: false, problems: [] },
    })
    expect(counts.findingChecks).toEqual({ passed: 0, total: 1 })
    expect(pillarCounts({ expected: 1, matched: 1, falseAlarms: 0 })).not.toHaveProperty(
      'findingChecks',
    )
  })
})

function required() {
  return { requiredFinding: { severity: 'low' as const } }
}

describe('a saved pillar result', () => {
  const raw = (findings: object[]) =>
    JSON.stringify({ findings, skills: [], reads: [], searches: [] })
  const read = (item: object, findings: object[]) =>
    readCaseResult(
      { id: 'c', kind: 'negative', expected: [], ...item } as never,
      'correctness',
      'out',
      undefined,
      { exists: () => true, readFile: () => raw(findings) },
    )

  it('is graded on the finding checks the case states, and on none otherwise', () => {
    const bad = read({ forbiddenPaths: ['a.mts'] }, [finding({ path: 'a.mts' })])
    expect('score' in bad && bad.score.findingChecks?.passed).toBe(false)
    const good = read({ forbiddenPaths: ['a.mts'] }, [])
    expect('score' in good && good.score.findingChecks?.passed).toBe(true)
    const none = read({}, [])
    expect('score' in none && none.score).not.toHaveProperty('findingChecks')
  })
})

describe('a saved pillar result graded on requiredFinding', () => {
  const claim = (pillar: string, path: string) => ({
    pillar,
    severity: 'low',
    path,
    lines: null,
    claim: 'c',
  })
  const item = {
    id: 'c',
    kind: 'positive',
    expected: [claim('rules', 'a.sql'), claim('design', 'a.sql')],
    requiredFinding: { severity: 'low', pillar: 'rules' },
  }
  const read = (pillar: 'rules' | 'design', findings: object[]) =>
    readCaseResult(item as never, pillar, 'out', undefined, {
      exists: () => true,
      readFile: () => JSON.stringify({ findings, skills: [], reads: [], searches: [] }),
    })
  const at = (extra: object) => finding({ pillar: 'rules', path: 'a.sql', ...extra })
  const checks = (result: ReturnType<typeof read>) => ('score' in result ? result.score : undefined)

  it('fails a rules run whose credited finding is medium, though an unrelated finding is low', () => {
    const result = checks(
      read('rules', [at({ severity: 'medium' }), at({ severity: 'low', path: 'b.sql' })]),
    )
    expect(result?.matched).toBe(1)
    expect(result?.findingChecks?.passed).toBe(false)
  })

  it('passes a rules run whose credited finding is low', () => {
    const result = checks(read('rules', [at({ severity: 'low' })]))
    expect(result?.findingChecks).toEqual({ passed: true, problems: [] })
  })

  it('fails a rules run that credits no finding to the claim', () => {
    const result = checks(read('rules', [at({ severity: 'low', path: 'b.sql' })]))
    expect(result?.matched).toBe(0)
    expect(result?.findingChecks?.passed).toBe(false)
  })

  it('grades the pillars the case expects from when the requirement names none, and no others', () => {
    const run = (pillar: 'rules' | 'design', expected: object[], findings: object[]) =>
      checks(
        readCaseResult(
          { id: 'c', kind: 'positive', expected, requiredFinding: { severity: 'low' } } as never,
          pillar,
          'out',
          undefined,
          {
            exists: () => true,
            readFile: () => JSON.stringify({ findings, skills: [], reads: [], searches: [] }),
          },
        ),
      )
    expect(
      run('rules', [claim('rules', 'a.sql')], [at({ severity: 'medium' })])?.findingChecks?.passed,
    ).toBe(false)
    expect(
      run('design', [claim('rules', 'a.sql')], [at({ severity: 'medium' })]),
    ).not.toHaveProperty('findingChecks')
  })

  it('does not grade a design run on the rules requirement', () => {
    const result = checks(read('design', [at({ pillar: 'design', severity: 'medium' })]))
    expect(result?.matched).toBe(1)
    expect(result).not.toHaveProperty('findingChecks')
  })
})

describe('what a failed check names', () => {
  it('states only the part the case requires', () => {
    expect(gradeFindingChecks({ requiredFinding: { severity: 'low' } }, [])?.problems[0]).toBe(
      'no finding with severity low and a body starting ""',
    )
    expect(gradeFindingChecks({ requiredFinding: { bodyPrefix: 'Fixed' } }, [])?.problems[0]).toBe(
      'no finding with severity any and a body starting "Fixed"',
    )
  })

  it('records a passed pillar check as 1 of 1', () => {
    const counts = pillarCounts({
      expected: 1,
      matched: 1,
      falseAlarms: 0,
      findingChecks: { passed: true, problems: [] },
    })
    expect(counts.findingChecks).toEqual({ passed: 1, total: 1 })
  })
})

describe('the cases that state the checks', () => {
  const load = (file: string): Array<Record<string, unknown>> =>
    JSON.parse(
      readFileSync(new URL(`../../../benchmarks/review/${file}`, import.meta.url), 'utf8'),
    ) as Array<Record<string, unknown>>
  const find = (file: string, id: string) =>
    parseFindingChecks(
      load(file).find((c) => c.id === id)!,
      id,
    )

  it('declare what their reason says', () => {
    expect(find('stack-verifier.json', 'stack-verifier-later-member-fixes')).toEqual({
      requiredFinding: { severity: 'low', bodyPrefix: 'Fixed in #302: ' },
    })
    expect(find('synthetic.json', 'carried-own-line-interacts')).toEqual({
      forbiddenPaths: ['src/money.mts'],
    })
  })
})
