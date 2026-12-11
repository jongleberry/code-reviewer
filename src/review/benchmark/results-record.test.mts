import { describe, expect, it } from 'vitest'

import { isCalendarDate } from './results-date.mts'
import {
  EMPTY_RECORD,
  mergeRuns,
  parseResults,
  serializeResults,
  type RecordedRun,
} from './results-record.mts'

const run = (over: Partial<RecordedRun> = {}): RecordedRun => ({
  step: 'design',
  arm: 'with-skills',
  out: 'out-1',
  date: '2026-12-04',
  commit: 'abc1234',
  model: 'sonnet',
  judge: 'opus',
  rows: [{ caseId: 'case-a', attempts: 1, passed: 1, total: 2 }],
  ...over,
})

describe('mergeRuns', () => {
  it('merges a run into an empty record', () => {
    const record = mergeRuns(EMPTY_RECORD, [run()])
    expect(record.cases['case-a']?.design?.['with-skills']).toEqual({
      attempts: 1,
      passed: 1,
      total: 2,
      date: '2026-12-04',
      commit: 'abc1234',
      model: 'sonnet',
      judge: 'opus',
      runs: { 'out-1': { attempts: 1, passed: 1, total: 2 } },
    })
    expect(EMPTY_RECORD.cases).toEqual({})
  })

  it('replaces only the case, step and arm entries the run measured', () => {
    const first = mergeRuns(EMPTY_RECORD, [
      run(),
      run({ arm: 'no-rules' }),
      run({ step: 'verifier' }),
      run({ rows: [{ caseId: 'case-b', attempts: 1, passed: 2, total: 2 }] }),
    ])
    const next = mergeRuns(first, [
      run({
        date: '2026-12-05',
        commit: 'def5678',
        out: 'out-2',
        rows: [{ caseId: 'case-a', attempts: 1, passed: 2, total: 2 }],
      }),
    ])
    expect(next.cases['case-a']?.design?.['with-skills']).toMatchObject({
      date: '2026-12-05',
      commit: 'def5678',
      passed: 2,
      attempts: 1,
      runs: { 'out-2': { attempts: 1, passed: 2, total: 2 } },
    })
    expect(next.cases['case-a']?.design?.['no-rules']).toEqual(
      first.cases['case-a']?.design?.['no-rules'],
    )
    expect(next.cases['case-a']?.verifier).toEqual(first.cases['case-a']?.verifier)
    expect(next.cases['case-b']).toEqual(first.cases['case-b'])
  })

  it('adds attempts of the same date, commit, model and judge, each --out once', () => {
    const row = (passed: number) => [
      {
        caseId: 'case-a',
        attempts: 1,
        passed,
        total: 2,
        verdict: { passed: 1, total: 1 },
        summary: { passed: passed === 2 ? 1 : 0, total: 1 },
      },
    ]
    let record = mergeRuns(EMPTY_RECORD, [run({ out: 'a', rows: row(2) })])
    record = mergeRuns(record, [run({ out: 'b', rows: row(1) })])
    record = mergeRuns(record, [run({ out: 'c', rows: row(2) })])
    expect(record.cases['case-a']?.design?.['with-skills']).toMatchObject({
      attempts: 3,
      passed: 5,
      total: 6,
      verdict: { passed: 3, total: 3 },
      summary: { passed: 2, total: 3 },
    })
    // Recording `b` again replaces its counts instead of counting it twice.
    record = mergeRuns(record, [run({ out: 'b', rows: row(0) })])
    expect(record.cases['case-a']?.design?.['with-skills']).toMatchObject({
      attempts: 3,
      passed: 4,
      total: 6,
    })
  })

  it('starts over when the date, commit, model or judge differs', () => {
    const base = mergeRuns(EMPTY_RECORD, [run({ out: 'a' }), run({ out: 'b' })])
    expect(base.cases['case-a']?.design?.['with-skills']?.attempts).toBe(2)
    for (const over of [
      { commit: 'fff0000' },
      { date: '2026-12-06' },
      { model: 'haiku' },
      { judge: undefined },
    ]) {
      const next = mergeRuns(base, [run({ out: 'c', ...over })])
      expect(next.cases['case-a']?.design?.['with-skills']).toMatchObject({
        attempts: 1,
        runs: { c: { attempts: 1 } },
      })
    }
  })
})

describe('serializeResults and parseResults', () => {
  it('writes sorted keys with a trailing newline and reads them back', () => {
    const record = mergeRuns(EMPTY_RECORD, [
      run({
        rows: [
          { caseId: 'zeta', attempts: 1, passed: 1, total: 1 },
          { caseId: 'alpha', attempts: 1, passed: 0, total: 1 },
        ],
      }),
    ])
    const text = serializeResults(record)
    expect(text.endsWith('}\n')).toBe(true)
    expect(text.indexOf('"alpha"')).toBeLessThan(text.indexOf('"zeta"'))
    expect(text.indexOf('"attempts"')).toBeLessThan(text.indexOf('"commit"'))
    expect(parseResults(text, 'results.json')).toEqual(record)
    expect(serializeResults(parseResults(text, 'results.json'))).toBe(text)
  })

  it('accepts the empty record', () => {
    expect(parseResults(serializeResults(EMPTY_RECORD), 'r.json')).toEqual(EMPTY_RECORD)
  })

  type Json = Record<string, unknown>
  const good = () => JSON.parse(serializeResults(mergeRuns(EMPTY_RECORD, [run()]))) as Json
  const entry = (record: Json) =>
    (((record.cases as Record<string, Json>)['case-a'] as Json).design as Json)[
      'with-skills'
    ] as Json

  it.each([
    ['not json', '{', 'r.json: not valid JSON'],
    ['no version', '{"cases":{}}', 'r.json: version must be 1'],
    ['cases array', '{"version":1,"cases":[]}', 'r.json: cases must be an object'],
  ])('rejects %s', (_name, text, message) => {
    expect(() => parseResults(text, 'r.json')).toThrow(message)
  })

  it.each([
    ['date', (e: Json) => (e.date = '12/04/2026'), 'cases.case-a.design.with-skills.date'],
    ['commit', (e: Json) => (e.commit = 'xyz'), 'cases.case-a.design.with-skills.commit'],
    ['model', (e: Json) => delete e.model, 'cases.case-a.design.with-skills.model'],
    ['passed above total', (e: Json) => (e.passed = 3), 'cases.case-a.design.with-skills.total'],
    ['passed', (e: Json) => (e.passed = 'x'), 'cases.case-a.design.with-skills.passed'],
    ['attempts', (e: Json) => (e.attempts = 0), 'cases.case-a.design.with-skills.attempts'],
    ['runs', (e: Json) => (e.runs = {}), 'cases.case-a.design.with-skills.runs'],
    ['sum mismatch', (e: Json) => (e.passed = 2), 'differ from the sum of its runs'],
    ['verdict', (e: Json) => (e.verdict = { passed: 2, total: 1 }), 'with-skills.verdict'],
    ['verdict shape', (e: Json) => (e.verdict = 'yes'), 'with-skills.verdict'],
    ['verdict passed', (e: Json) => (e.verdict = { passed: 'x', total: 1 }), 'with-skills.verdict'],
    ['verdict total', (e: Json) => (e.verdict = { passed: 1, total: -1 }), 'with-skills.verdict'],
    ['judge', (e: Json) => (e.judge = ''), 'with-skills.judge'],
    ['date value', (e: Json) => (e.date = '2026-13-01'), 'with-skills.date'],
    ['date day', (e: Json) => (e.date = '2026-02-30'), 'with-skills.date'],
    ['verdict sum', (e: Json) => (e.verdict = { passed: 1, total: 1 }), 'differ from the sum'],
    ['summary', (e: Json) => (e.summary = { passed: 2, total: 1 }), 'with-skills.summary'],
    ['summary shape', (e: Json) => (e.summary = true), 'with-skills.summary'],
    ['summary sum', (e: Json) => (e.summary = { passed: 1, total: 1 }), 'differ from the sum'],
    ['run', (e: Json) => Object.assign(e, { runs: { a: 3 } }), 'runs.a must be an object'],
  ])('rejects a bad %s, naming the file and key', (_name, edit, message) => {
    const record = good()
    edit(entry(record))
    expect(() => parseResults(JSON.stringify(record), 'results.json')).toThrow(/^results\.json: /u)
    expect(() => parseResults(JSON.stringify(record), 'results.json')).toThrow(message)
  })
})

describe('parseResults shapes', () => {
  it.each([
    ['case', '{"version":1,"cases":{"a":1}}', 'cases.a must be an object keyed by step'],
    ['step', '{"version":1,"cases":{"a":{"s":1}}}', 'cases.a.s must be an object keyed by arm'],
    ['entry', '{"version":1,"cases":{"a":{"s":{"x":1}}}}', 'cases.a.s.x must be an object'],
  ])('rejects a bad %s', (_name, text, message) => {
    expect(() => parseResults(text, 'r.json')).toThrow(`r.json: ${message}`)
  })
})

describe('own-key handling', () => {
  it('keeps case ids that name inherited properties through record and reload', () => {
    const rows = ['__proto__', 'constructor', 'toString'].map((caseId) => ({
      caseId,
      attempts: 1,
      passed: 1,
      total: 1,
    }))
    const record = mergeRuns(EMPTY_RECORD, [run({ rows })])
    const text = serializeResults(record)
    const again = parseResults(text, 'r.json')
    for (const id of ['__proto__', 'constructor', 'toString'])
      expect(Object.hasOwn(again.cases, id)).toBe(true)
    expect(serializeResults(again)).toBe(text)
    expect(({} as Record<string, unknown>).design).toBeUndefined()
    expect(Object.keys(mergeRuns(again, [run({ rows, out: 'out-2' })]).cases)).toHaveLength(3)
  })
})

describe('isCalendarDate', () => {
  it.each([
    ['2028-02-29', true],
    ['2026-02-29', false],
    ['2026-13-01', false],
    ['2026-02-30', false],
    ['26-12-04', false],
  ])('%s is %s', (value, expected) => {
    expect(isCalendarDate(value)).toBe(expected)
  })
})
