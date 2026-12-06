import { describe, expect, it } from 'vitest'

import {
  gradeRounds,
  regradeRounds,
  plantedKept,
  renderRounds,
  summarizeRounds,
} from './follow-up-rounds-grade.mts'
import type { VerifierInput } from './verifier-input.mts'
import type { VerifierOutput } from './verifier-run.mts'

const finding = { pillar: 'correctness', severity: 'high', title: 't', body: 'b' } as const
const input = (planted: Array<[number, number]> = []): VerifierInput => ({
  findings: [finding, finding],
  real: [],
  planted,
})
const output = (sources: number[][]): VerifierOutput => ({
  summary: 's',
  findings: sources.map(() => finding),
  questions: [],
  sources,
})
const answer = (round: number, paths: string[]) => ({ round, question: 'q?', paths })

describe('plantedKept', () => {
  it('is true when an output finding cites the planted finding or its copy', () => {
    expect(plantedKept(input(), output([[0]]))).toBe(true)
    expect(plantedKept(input([[0, 1]]), output([[1]]))).toBe(true)
    expect(plantedKept(input([[0, 1]]), output([[], [2]]))).toBe(false)
    expect(plantedKept(input(), output([]))).toBe(false)
  })
})

describe('gradeRounds', () => {
  it('passes a case that asked for the expected path and kept the finding', () => {
    const grade = gradeRounds(
      { asks: true, paths: ['src/a.mts', 'src/b.mts'], outcome: 'kept' },
      1,
      [answer(1, ['./src/a.mts', 'src/b.mts']), answer(2, ['src/c.mts'])],
      true,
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
    const missing = gradeRounds({ asks: true, paths: ['src/a.mts'] }, 1, [answer(1, ['x'])], true)
    expect(missing).toMatchObject({ asksOk: true, pathsOk: false, passed: false })
    expect(missing.outcomeOk).toBeUndefined()
    const dropped = gradeRounds({ asks: true, outcome: 'dropped' }, 1, [answer(1, ['x'])], true)
    expect(dropped).toMatchObject({ outcome: 'kept', outcomeOk: false, passed: false })
    const unwanted = gradeRounds({ asks: false, outcome: 'kept' }, 1, [answer(1, ['x'])], true)
    expect(unwanted).toMatchObject({ asked: true, asksOk: false, passed: false })
    const silent = gradeRounds({ asks: true }, 1, [], true)
    expect(silent).toMatchObject({ asked: false, asksOk: false, passed: false })
  })

  it('grades only the outcome when no round was offered (the control arm)', () => {
    const grade = gradeRounds({ asks: true, paths: ['a'], outcome: 'dropped' }, 0, [], false)
    expect(grade).toEqual({
      rounds: 0,
      asked: false,
      questions: [],
      outcome: 'dropped',
      outcomeOk: true,
      passed: true,
    })
    expect(gradeRounds({ asks: true }, 0, [], true)).toMatchObject({ passed: true })
  })
})

describe('summarizeRounds and renderRounds', () => {
  const kept = gradeRounds(
    { asks: true, paths: ['a'], outcome: 'kept' },
    1,
    [answer(1, ['a'])],
    true,
  )
  const wrong = gradeRounds({ asks: false, outcome: 'kept' }, 1, [answer(1, ['a'])], false)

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
    const control = gradeRounds({ asks: true, outcome: 'kept' }, 0, [], true)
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
    const bare = gradeRounds({ asks: true }, 1, [answer(1, ['x'])], true)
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
      regradeRounds({ roundsCheck: { asks: true, outcome: 'kept' } }, saved(undefined)),
    ).toMatchObject({
      rounds: 0,
      outcomeOk: true,
    })
    expect(
      regradeRounds({ roundsCheck: { asks: true, outcome: 'dropped' } }, saved(undefined)),
    ).toMatchObject({
      outcomeOk: false,
      passed: false,
    })
    expect(
      regradeRounds({ roundsCheck: { asks: true } }, saved(1, [answer(1, ['x'])])),
    ).toMatchObject({ rounds: 1, asked: true, asksOk: true })
    expect(regradeRounds({}, saved(undefined))).toBeUndefined()
  })
})
