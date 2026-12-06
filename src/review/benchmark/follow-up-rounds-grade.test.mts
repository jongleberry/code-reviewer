import { describe, expect, it } from 'vitest'

import {
  gradeRounds,
  regradeRounds,
  plantedKept,
  renderRounds,
  summarizeRounds,
} from './follow-up-rounds-grade.mts'
import { assertRoundsFindings } from './follow-up-rounds-findings.mts'
import type { RoundsCheck } from './follow-up-rounds-check.mts'
import type { VerifierInput } from './verifier-input.mts'
import type { VerifierOutput } from './verifier-run.mts'

const finding = { pillar: 'correctness', severity: 'high', title: 't', body: 'b' } as const
const input = (planted: Array<[number, number]> = [], count = 2): VerifierInput => ({
  findings: Array.from({ length: count }, () => finding),
  real: [],
  planted,
})
const output = (sources: number[][]): VerifierOutput => ({
  summary: 's',
  findings: sources.map(() => finding),
  questions: [],
  sources,
})
const keptAll = () => true
const keptNone = () => false
const answer = (round: number, paths: string[]) => ({ round, question: 'q?', paths })

describe('plantedKept', () => {
  it('is true when an output finding cites the planted finding or its copy', () => {
    expect(plantedKept(input(), output([[0]]))).toBe(true)
    expect(plantedKept(input([[0, 1]]), output([[1]]))).toBe(true)
    expect(plantedKept(input([[0, 1]]), output([[], [2]]))).toBe(false)
    expect(plantedKept(input(), output([]))).toBe(false)
  })

  it('answers for the planted finding it is asked about', () => {
    const planted = input([[1, 2]])
    expect(plantedKept(planted, output([[1]]), 1)).toBe(true)
    expect(plantedKept(planted, output([[2]]), 1)).toBe(true)
    expect(plantedKept(planted, output([[1]]), 0)).toBe(false)
    expect(plantedKept(planted, output([[0]]), 0)).toBe(true)
  })
})

describe('gradeRounds', () => {
  it('passes a case that asked for the expected path and kept the finding', () => {
    const grade = gradeRounds(
      { asks: true, paths: ['src/a.mts', 'src/b.mts'], outcome: 'kept' },
      1,
      [answer(1, ['./src/a.mts', 'src/b.mts']), answer(2, ['src/c.mts'])],
      keptAll,
    )
    expect(grade).toEqual({
      rounds: 1,
      asked: true,
      questions: [{ question: 'q?', paths: ['./src/a.mts', 'src/b.mts'] }],
      asksOk: true,
      paths: [
        { path: 'src/a.mts', asked: true },
        { path: 'src/b.mts', asked: true },
      ],
      pathsOk: true,
      outcome: 'kept',
      outcomeOk: true,
      passed: true,
    })
  })

  it('fails on a missing path, a wrong outcome, or a question nobody expected', () => {
    const missing = gradeRounds(
      { asks: true, paths: ['src/a.mts'] },
      1,
      [answer(1, ['x'])],
      keptAll,
    )
    expect(missing).toMatchObject({ asksOk: true, pathsOk: false, passed: false })
    expect(missing.outcomeOk).toBeUndefined()
    const dropped = gradeRounds({ asks: true, outcome: 'dropped' }, 1, [answer(1, ['x'])], keptAll)
    expect(dropped).toMatchObject({ outcome: 'kept', outcomeOk: false, passed: false })
    const unwanted = gradeRounds({ asks: false, outcome: 'kept' }, 1, [answer(1, ['x'])], keptAll)
    expect(unwanted).toMatchObject({ asked: true, asksOk: false, passed: false })
    const silent = gradeRounds({ asks: true }, 1, [], keptAll)
    expect(silent).toMatchObject({ asked: false, asksOk: false, passed: false })
  })

  it('grades only the outcome when no round was offered (the control arm)', () => {
    const grade = gradeRounds({ asks: true, paths: ['a'], outcome: 'dropped' }, 0, [], keptNone)
    expect(grade).toEqual({
      rounds: 0,
      asked: false,
      questions: [],
      outcome: 'dropped',
      outcomeOk: true,
      passed: true,
    })
    expect(gradeRounds({ asks: true }, 0, [], keptAll)).toMatchObject({ passed: true })
  })
})

describe('summarizeRounds and renderRounds', () => {
  const kept = gradeRounds(
    { asks: true, paths: ['a'], outcome: 'kept' },
    1,
    [answer(1, ['a'])],
    keptAll,
  )
  const wrong = gradeRounds({ asks: false, outcome: 'kept' }, 1, [answer(1, ['a'])], keptNone)

  it('counts each check apart', () => {
    expect(summarizeRounds([kept, wrong, undefined])).toEqual([
      {
        rounds: 1,
        cases: 2,
        asksOk: 1,
        pathsOk: 1,
        pathsTotal: 1,
        outcomeOk: 1,
        outcomeTotal: 2,
        findingsOk: 0,
        findingsTotal: 0,
        probeCases: 0,
        probeAsked: 0,
        probePaths: [],
        passed: 1,
      },
    ])
    expect(summarizeRounds([undefined])).toEqual([])
  })

  it('renders the counts, and says a control arm was offered no round', () => {
    const lines = renderRounds(summarizeRounds([kept, wrong]))
    expect(lines.join('\n')).toBe(
      [
        'Follow-up rounds offered: 1.',
        'Asked as expected: 1 of 2.',
        'Expected paths asked: 1 of 1.',
        'Planted finding outcome as expected: 1 of 2.',
        'Rounds checks passed: 1 of 2.',
      ].join('\n'),
    )
    const control = gradeRounds({ asks: true, outcome: 'kept' }, 0, [], keptAll)
    expect(renderRounds(summarizeRounds([control])).join('\n')).toContain(
      'Follow-up rounds offered: 0 (control; asking is not graded).',
    )
    expect(renderRounds([])).toEqual([])
    const mixed = renderRounds(summarizeRounds([control, kept, wrong])).join('\n')
    expect(mixed).toBe(
      [
        'Follow-up rounds offered: 0 (control; asking is not graded).',
        'Planted finding outcome as expected: 1 of 1.',
        'Rounds checks passed: 1 of 1.',
        'Follow-up rounds offered: 1.',
        'Asked as expected: 1 of 2.',
        'Expected paths asked: 1 of 1.',
        'Planted finding outcome as expected: 1 of 2.',
        'Rounds checks passed: 1 of 2.',
      ].join('\n'),
    )
    const bare = gradeRounds({ asks: true }, 1, [answer(1, ['x'])], keptAll)
    expect(renderRounds(summarizeRounds([bare]))).toEqual([
      'Follow-up rounds offered: 1.',
      'Asked as expected: 1 of 1.',
      'Rounds checks passed: 1 of 1.',
    ])
  })
})

describe('regradeRounds', () => {
  const saved = (limit: number | undefined, answers: ReturnType<typeof answer>[] = []) => ({
    input: input(),
    output: output([[0]]),
    ...(limit === undefined ? {} : { rounds: { limit, answers } }),
  })

  it('grades a saved result against the case as it reads now', () => {
    expect(
      regradeRounds({ id: 'c1', roundsCheck: { asks: true, outcome: 'kept' } }, saved(undefined)),
    ).toMatchObject({
      rounds: 0,
      outcomeOk: true,
    })
    expect(
      regradeRounds(
        { id: 'c1', roundsCheck: { asks: true, outcome: 'dropped' } },
        saved(undefined),
      ),
    ).toMatchObject({
      outcomeOk: false,
      passed: false,
    })
    expect(
      regradeRounds({ id: 'c1', roundsCheck: { asks: true } }, saved(1, [answer(1, ['x'])])),
    ).toMatchObject({ rounds: 1, asked: true, asksOk: true })
    expect(regradeRounds({ id: 'c1' }, saved(undefined))).toBeUndefined()
  })
})

describe('an outcome per planted finding', () => {
  const check: RoundsCheck = {
    outcomes: [
      { finding: 0, outcome: 'kept' },
      { finding: 1, outcome: 'dropped' },
      { finding: 2, outcome: 'kept' },
    ],
  }
  const keeping =
    (...kept: number[]) =>
    (finding: number) =>
      kept.includes(finding)

  it('passes only when every finding is handled as expected', () => {
    const grade = gradeRounds(check, 0, [], keeping(0, 2))
    expect(grade).toEqual({
      rounds: 0,
      asked: false,
      questions: [],
      outcome: 'kept',
      outcomes: [
        { finding: 0, expected: 'kept', outcome: 'kept', ok: true },
        { finding: 1, expected: 'dropped', outcome: 'dropped', ok: true },
        { finding: 2, expected: 'kept', outcome: 'kept', ok: true },
      ],
      outcomesOk: true,
      passed: true,
    })
    const wrong = gradeRounds(check, 0, [], keeping(0, 1))
    expect(wrong.outcomes?.map((one) => one.ok)).toEqual([true, false, false])
    expect(wrong).toMatchObject({ outcomesOk: false, passed: false })
  })

  it('does not grade asking when the check leaves asks out, and still records it', () => {
    const asked = gradeRounds(check, 1, [answer(1, ['src/a.mts'])], keeping(0, 2))
    expect(asked).toMatchObject({ asked: true, passed: true })
    expect(asked.asksOk).toBeUndefined()
    const silent = gradeRounds(check, 1, [], keeping(0, 2))
    expect(silent).toMatchObject({ asked: false, passed: true })
    expect(silent.asksOk).toBeUndefined()
  })

  it('counts the findings handled as expected and reports asking as an observation', () => {
    const one = gradeRounds(check, 1, [answer(1, ['./src/b.mts', 'src/a.mts'])], keeping(0, 2))
    const two = gradeRounds(check, 1, [], keeping(0, 1))
    const three = gradeRounds(check, 1, [answer(1, ['src/a.mts'])], keeping(0, 2))
    const [summary] = summarizeRounds([one, two, three])
    expect(summary).toMatchObject({
      cases: 3,
      findingsOk: 7,
      findingsTotal: 9,
      probeCases: 3,
      probeAsked: 2,
      probePaths: ['src/a.mts', 'src/b.mts'],
      passed: 2,
    })
    expect(renderRounds(summarizeRounds([one, two, three])).join('\n')).toBe(
      [
        'Follow-up rounds offered: 1.',
        'Asked: 2 of 3 cases (observed, not graded): src/a.mts, src/b.mts.',
        'Planted findings handled as expected: 7 of 9.',
        'Rounds checks passed: 2 of 3.',
      ].join('\n'),
    )
    const none = gradeRounds(check, 1, [], keeping(0, 2))
    expect(renderRounds(summarizeRounds([none])).join('\n')).toContain(
      'Asked: 0 of 1 cases (observed, not graded).',
    )
  })

  it('does not report asking for the control arm', () => {
    const lines = renderRounds(summarizeRounds([gradeRounds(check, 0, [], keeping(0, 2))]))
    expect(lines).toEqual([
      'Follow-up rounds offered: 0 (control; asking is not graded).',
      'Planted findings handled as expected: 3 of 3.',
      'Rounds checks passed: 1 of 1.',
    ])
  })

  it('grades a saved result per finding as the case reads now', () => {
    const saved = {
      input: input([[2, 3]], 4),
      output: output([[0]]),
    }
    expect(regradeRounds({ id: 'c1', roundsCheck: check }, saved)).toMatchObject({
      outcomesOk: false,
      outcomes: [
        { finding: 0, ok: true },
        { finding: 1, ok: true },
        { finding: 2, ok: false },
      ],
    })
  })
})

describe('assertRoundsFindings', () => {
  const outcomes: RoundsCheck = {
    outcomes: [
      { finding: 0, outcome: 'kept' },
      { finding: 2, outcome: 'dropped' },
    ],
  }

  it('stops on a finding index the planted findings file does not have', () => {
    expect(() => assertRoundsFindings({ id: 'c1', roundsCheck: outcomes }, 2)).toThrow(
      'c1: roundsCheck names planted finding 2, but the planted findings file has 2.',
    )
    expect(() => assertRoundsFindings({ id: 'c1', roundsCheck: { outcome: 'kept' } }, 0)).toThrow(
      'c1: roundsCheck names planted finding 0, but the planted findings file has 0.',
    )
  })

  it('accepts indexes that exist, and a check that names no finding', () => {
    expect(() => assertRoundsFindings({ id: 'c1', roundsCheck: outcomes }, 3)).not.toThrow()
    expect(() => assertRoundsFindings({ id: 'c1', roundsCheck: { asks: true } }, 0)).not.toThrow()
    expect(() => assertRoundsFindings({ id: 'c1' }, 0)).not.toThrow()
  })

  it('refuses to regrade a saved result whose case names a missing finding', () => {
    const saved = { input: input([[0, 1]]), output: output([[0]]) }
    expect(() =>
      regradeRounds(
        { id: 'c1', roundsCheck: { outcomes: [{ finding: 1, outcome: 'dropped' }] } },
        saved,
      ),
    ).toThrow('c1: roundsCheck names planted finding 1, but the planted findings file has 1.')
  })
})
