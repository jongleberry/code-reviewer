import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import { casesForPillar, isFixtureCase, parseEvalCases } from './cases.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

function positive(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'p1',
    repo: 'acme/widgets',
    pr: 3,
    title: 'Title',
    baseSha: SHA_A,
    headSha: SHA_B,
    kind: 'positive',
    reason: 'why',
    expected: [{ pillar: 'history', severity: 'high', path: 'a.ts', lines: [3, 5], claim: 'bad' }],
    ...overrides,
  }
}

function negative(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return positive({ id: 'n1', kind: 'negative', expected: [], ...overrides })
}

function message(raw: unknown): string {
  try {
    parseEvalCases(raw)
  } catch (error) {
    expect(error).toBeInstanceOf(ReviewError)
    return (error as Error).message
  }
  throw new Error('expected a failure')
}

describe('parseEvalCases', () => {
  it('parses positive and negative cases', () => {
    const [first, second] = parseEvalCases([positive(), negative({ reason: undefined })])
    expect(first).toEqual({
      id: 'p1',
      repo: 'acme/widgets',
      pr: 3,
      title: 'Title',
      baseSha: SHA_A,
      headSha: SHA_B,
      kind: 'positive',
      reason: 'why',
      expected: [
        { pillar: 'history', severity: 'high', path: 'a.ts', lines: [3, 5], claim: 'bad' },
      ],
    })
    expect(second).toMatchObject({ id: 'n1', reason: '', expected: [] })
  })

  it('accepts the guard step as an expected pillar', () => {
    const [item] = parseEvalCases([
      positive({ expected: [{ pillar: 'guard', severity: 'low', claim: 'no guard' }] }),
    ])
    expect(item?.expected[0]?.pillar).toBe('guard')
  })

  it('accepts the coverage pass as an expected pillar on a case that declares coverageFiles', () => {
    const fixture: Record<string, unknown> = {
      ...positive({
        coverageFiles: ['a.ts'],
        expected: [{ pillar: 'coverage', severity: 'low', claim: 'c' }],
      }),
      fixture: 'fixtures/a',
    }
    for (const field of ['repo', 'pr', 'baseSha', 'headSha']) delete fixture[field]
    const [item] = parseEvalCases([fixture], '/cases')
    expect(item?.expected[0]?.pillar).toBe('coverage')
    expect(item?.coverageFiles).toEqual(['a.ts'])
  })

  it('refuses a correctness expectation on a case that declares coverageFiles', () => {
    const fixture: Record<string, unknown> = {
      ...positive({
        id: 'cov-mixed',
        coverageFiles: ['a.ts'],
        expected: [
          { pillar: 'coverage', severity: 'low', claim: 'c' },
          { pillar: 'correctness', severity: 'low', claim: 'k' },
        ],
      }),
      fixture: 'fixtures/a',
    }
    for (const field of ['repo', 'pr', 'baseSha', 'headSha']) delete fixture[field]
    expect(() => parseEvalCases([fixture], '/cases')).toThrow(
      /case cov-mixed declares coverageFiles, so it cannot expect a correctness finding/,
    )
  })

  it('accepts coverageFiles on a mined case, which snapshots a real pull request', () => {
    const [item] = parseEvalCases([
      positive({
        coverageFiles: ['a.ts', 'b.ts'],
        expected: [{ pillar: 'coverage', severity: 'low', claim: 'c' }],
      }),
    ])
    expect(item?.coverageFiles).toEqual(['a.ts', 'b.ts'])
    expect(item).toMatchObject({ repo: 'acme/widgets', pr: 3 })
  })

  it('refuses a correctness expectation next to coverageFiles on a mined case too', () => {
    expect(
      message([
        positive({
          coverageFiles: ['a.ts'],
          expected: [{ pillar: 'correctness', severity: 'low', claim: 'k' }],
        }),
      ]),
    ).toContain('cannot expect a correctness finding')
  })

  it('needs coverageFiles for a coverage finding', () => {
    const expected = [{ pillar: 'coverage', severity: 'low', claim: 'c' }]
    expect(message([positive({ expected })])).toContain(
      'a case expecting a coverage finding must declare coverageFiles',
    )
    expect(message([positive({ coverageFiles: [] })])).toContain('coverageFiles must be')
  })

  it('normalizes empty paths and missing lines to null', () => {
    const [item] = parseEvalCases([
      positive({
        expected: [
          { pillar: 'rules', severity: 'low', path: '', claim: 'c' },
          { pillar: 'rules', severity: 'low', path: 7, lines: null, claim: 'c' },
        ],
      }),
    ])
    expect(item?.expected.map((entry) => [entry.path, entry.lines])).toEqual([
      [null, null],
      [null, null],
    ])
  })

  it('parses a fixture case relative to the cases file', () => {
    const fixture: Record<string, unknown> = { ...positive(), fixture: 'fixtures/a' }
    for (const field of ['repo', 'pr', 'baseSha', 'headSha']) delete fixture[field]
    const [item] = parseEvalCases([fixture], '/cases')
    expect(item).toMatchObject({ id: 'p1', fixture: 'fixtures/a', fixtureDir: '/cases/fixtures/a' })
    expect(item).not.toHaveProperty('repo')
    expect(isFixtureCase(item as never)).toBe(true)
    expect(isFixtureCase(parseEvalCases([positive()])[0] as never)).toBe(false)
  })

  it('accepts an owner/name repoId on a fixture case', () => {
    const fixture: Record<string, unknown> = { ...positive(), fixture: 'f', repoId: 'acme/api' }
    for (const field of ['repo', 'pr', 'baseSha', 'headSha']) delete fixture[field]
    expect(parseEvalCases([fixture], '/cases')[0]).toMatchObject({ repoId: 'acme/api' })
    expect(message([{ ...fixture, repoId: 'api' }])).toBe('cases[0]: repoId must be owner/name')
    expect(message([{ ...fixture, repoId: 3 }])).toBe('cases[0]: repoId must be a string')
  })

  it('requires exactly one of fixture or the repo shape', () => {
    expect(message([positive({ fixture: 'f' })])).toBe(
      'cases[0]: a fixture case must not set repo, pr, baseSha, or headSha',
    )
    const bare = positive()
    for (const field of ['repo', 'pr', 'baseSha', 'headSha']) delete bare[field]
    expect(message([bare])).toBe('cases[0]: repo must be a string')
    expect(message([{ ...bare, fixture: '' }])).toBe('cases[0]: fixture must be a directory')
    expect(message([{ ...bare, fixture: 3 }])).toBe('cases[0]: fixture must be a string')
  })

  it('keeps the description a mined case records for its head', () => {
    const [parsed] = parseEvalCases([positive({ body: 'As it read then.' })])
    expect(parsed).toMatchObject({ pr: 3, body: 'As it read then.' })
    expect(parseEvalCases([positive()])[0]).not.toHaveProperty('body')
  })

  it('rejects non-array input and duplicate ids', () => {
    expect(message({})).toBe('Eval cases must be a JSON array.')
    expect(message([positive(), positive()])).toBe('Duplicate eval case id: p1')
  })

  it('rejects malformed cases', () => {
    expect(message([1])).toBe('cases[0]: must be an object')
    expect(message([positive({ id: 4 })])).toBe('cases[0]: id must be a string')
    expect(message([positive({ repo: 'bad' })])).toBe('cases[0]: repo must be owner/name')
    expect(message([positive({ baseSha: 'abc' })])).toBe(
      'cases[0]: baseSha and headSha must be full SHAs',
    )
    expect(message([positive({ headSha: 'abc' })])).toBe(
      'cases[0]: baseSha and headSha must be full SHAs',
    )
    expect(message([positive({ kind: 'other' })])).toBe(
      'cases[0]: kind must be positive or negative',
    )
    expect(message([positive({ pr: 0 })])).toBe('cases[0]: pr must be a positive integer')
    expect(message([positive({ pr: 'x' })])).toBe('cases[0]: pr must be a positive integer')
    expect(message([positive({ body: 4 })])).toBe('cases[0]: body must be a string')
    expect(message([positive({ expected: 'x' })])).toBe('cases[0]: expected must be an array')
    expect(message([positive({ expected: [] })])).toBe(
      'cases[0]: a positive case needs an expected finding',
    )
    expect(message([negative({ expected: [positive().expected] })])).toContain(
      'cases[0].expected[0]: must be an object',
    )
  })

  it('rejects a negative case with expectations', () => {
    const entry = { pillar: 'rules', severity: 'low', claim: 'c' }
    expect(message([negative({ expected: [entry] })])).toBe(
      'cases[0]: a negative case has no expected findings',
    )
  })

  it('rejects malformed expectations', () => {
    const entry = (extra: Record<string, unknown>) =>
      message([
        positive({ expected: [{ pillar: 'rules', severity: 'low', claim: 'c', ...extra }] }),
      ])
    expect(entry({ pillar: 'x' })).toBe('cases[0].expected[0]: unknown pillar')
    expect(entry({ severity: 'x' })).toBe('cases[0].expected[0]: unknown severity')
    expect(entry({ claim: 3 })).toBe('cases[0].expected[0]: claim must be a string')
    expect(entry({ lines: [1] })).toBe('cases[0].expected[0]: lines must be [start, end] or null')
    expect(entry({ lines: 'x' })).toBe('cases[0].expected[0]: lines must be [start, end] or null')
    for (const lines of [
      [0, 2],
      [3, 2],
      [1.5, 2],
      [1, 2.5],
      ['1', 2],
    ]) {
      expect(entry({ lines })).toBe(
        'cases[0].expected[0]: lines must be ascending positive integers',
      )
    }
  })
})

describe('parseEvalCases with a case filter', () => {
  const known = [{ name: 'alpha', when: 'w', point: 'p' }]
  const needsBeta = negative({
    id: 'n2',
    expectedTargets: ['ratchet-backend:x:beta'],
    focus: [{ target: 'ratchet-backend:x:gamma', expectedStatus: 'holds', reason: 'r' }],
  })

  it('resolves the checks only of the cases that run', () => {
    const raw = [positive(), needsBeta]
    expect(() => parseEvalCases(raw, '.', known)).toThrow('unknown target')
    const parsed = parseEvalCases(raw, '.', known, new Set(['p1']))
    expect(parsed.map((item) => item.id)).toEqual(['p1', 'n2'])
    expect(() => parseEvalCases(raw, '.', known, new Set(['n2']))).toThrow('unknown target')
  })

  it('parses a case that does not run without any targets given', () => {
    expect(parseEvalCases([positive(), needsBeta], '.', undefined, new Set(['p1']))).toHaveLength(2)
  })

  it('still validates the structure and ids of a case that does not run', () => {
    const only = new Set(['p1'])
    expect(() =>
      parseEvalCases([positive(), { ...needsBeta, kind: 'maybe' }], '.', known, only),
    ).toThrow('kind must be positive or negative')
    expect(() => parseEvalCases([positive(), 7], '.', known, only)).toThrow('must be an object')
    expect(() => parseEvalCases([positive(), positive()], '.', known, only)).toThrow('Duplicate')
  })
})

describe('expectedSkills', () => {
  it('accepts full names and any-of groups, and leaves it off otherwise', () => {
    const [with_, without] = parseEvalCases([
      positive({ expectedSkills: ['r:testing-rules', ['a:x', 'b:y']] }),
      negative(),
    ])
    expect(with_?.expectedSkills).toEqual(['r:testing-rules', ['a:x', 'b:y']])
    expect(without).not.toHaveProperty('expectedSkills')
  })

  it('rejects empty, non-array, and bare or non-string names', () => {
    const cases: Array<[unknown, string]> = [
      [[], 'expectedSkills must be a non-empty array'],
      ['r:testing-rules', 'expectedSkills must be a non-empty array'],
      [['testing-rules'], 'expectedSkills names must be full plugin:skill strings'],
      [[''], 'expectedSkills names must be full plugin:skill strings'],
      [[1], 'expectedSkills names must be full plugin:skill strings'],
      [[['a:x', 'bare']], 'expectedSkills names must be full plugin:skill strings'],
      [[[]], 'an expectedSkills any-of group must not be empty'],
    ]
    for (const [expectedSkills, text] of cases)
      expect(message([positive({ expectedSkills })])).toBe(`cases[0]: ${text}`)
  })
})

describe('expectedRules', () => {
  const skills = ['r:testing-rules']
  const rules = [{ skill: 'r:testing-rules', text: 'MUST NOT x' }]

  it('is kept when it names a listed skill and absent otherwise', () => {
    const [with_, without] = parseEvalCases([
      positive({ expectedSkills: skills, expectedRules: rules }),
      positive({ id: 'p2', expectedSkills: skills }),
    ])
    expect(with_?.expectedRules).toEqual(rules)
    expect(without).not.toHaveProperty('expectedRules')
  })

  it('rejects a rule of a skill the case does not list', () => {
    expect(message([positive({ expectedRules: rules })])).toBe(
      'cases[0]: expectedRules skill r:testing-rules is not in expectedSkills',
    )
  })
})

describe('forbiddenFixText', () => {
  it('is kept when listed and absent otherwise', () => {
    const [listed, plain] = parseEvalCases([
      positive({ forbiddenFixText: ['expect.poll'] }),
      positive({ id: 'p2' }),
    ])
    expect(listed?.forbiddenFixText).toEqual(['expect.poll'])
    expect(plain).not.toHaveProperty('forbiddenFixText')
  })

  it('rejects an empty list', () => {
    expect(message([positive({ forbiddenFixText: [] })])).toBe(
      'cases[0]: forbiddenFixText must be a non-empty array',
    )
  })
})

describe('requiredFixText', () => {
  it('is kept when listed and absent otherwise', () => {
    const [listed, plain] = parseEvalCases([
      positive({ requiredFixText: ['lint rule'] }),
      positive({ id: 'p2' }),
    ])
    expect(listed?.requiredFixText).toEqual(['lint rule'])
    expect(plain).not.toHaveProperty('requiredFixText')
  })

  it('rejects an empty list', () => {
    expect(message([positive({ requiredFixText: [] })])).toBe(
      'cases[0]: requiredFixText must be a non-empty array',
    )
  })
})

describe('expectedFlags', () => {
  it('is kept when listed and absent otherwise', () => {
    const [listed, plain] = parseEvalCases([
      positive({ expectedFlags: { absent: ['irreversible'] } }),
      positive({ id: 'p2' }),
    ])
    expect(listed?.expectedFlags).toEqual({ raised: [], absent: ['irreversible'] })
    expect(plain).not.toHaveProperty('expectedFlags')
  })

  it('rejects an empty object', () => {
    expect(message([positive({ expectedFlags: {} })])).toContain('needs at least one')
  })
})

describe('expectedSuggestion', () => {
  it('is kept when stated and absent otherwise', () => {
    const [text, none, plain] = parseEvalCases([
      positive({ expectedSuggestion: { text: 'return a', path: 'a.mts', line: 1 } }),
      positive({ id: 'p2', expectedSuggestion: 'none' }),
      positive({ id: 'p3' }),
    ])
    expect(text?.expectedSuggestion).toEqual({ text: 'return a', path: 'a.mts', line: 1 })
    expect(none?.expectedSuggestion).toBe('none')
    expect(plain).not.toHaveProperty('expectedSuggestion')
  })

  it('rejects another shape', () => {
    expect(message([positive({ expectedSuggestion: 'some' })])).toBe(
      'cases[0]: expectedSuggestion must be "none" or { "text": "<replacement>", "path": "<file>", "line": <last commented line>, "startLine"?: <first, at most line> }',
    )
  })
})

describe('casesForPillar', () => {
  it('keeps positives for the pillar and every negative', () => {
    const cases = parseEvalCases([
      positive(),
      positive({
        id: 'p2',
        expected: [{ pillar: 'rules', severity: 'low', claim: 'c' }],
      }),
      negative(),
    ])
    expect(casesForPillar(cases, 'history').map((item) => item.id)).toEqual(['p1', 'n1'])
    expect(casesForPillar(cases, 'design').map((item) => item.id)).toEqual(['n1'])
  })

  it('reads an optional review time with a Z or an explicit offset', () => {
    for (const time of [
      '2030-01-01T07:46:00Z',
      '2030-01-01T07:46:00.5+02:00',
      '2030-01-01T07:46-08:00',
    ]) {
      expect(parseEvalCases([negative({ reviewedAt: time })])[0]?.reviewedAt).toBe(time)
    }
    expect(parseEvalCases([negative()])[0]?.reviewedAt).toBeUndefined()
  })

  it('rejects a review time that is not a time or has no zone, naming the case and field', () => {
    for (const time of ['soon', 5, '2030-01-03T23:30:00', '2030-01-03', '2030-13-45T00:00:00Z']) {
      expect(() => parseEvalCases([negative({ reviewedAt: time })])).toThrow(
        'cases[0]: reviewedAt must be an ISO time ending in Z or an explicit offset',
      )
    }
  })

  it('runs a negative that names pillars on those only, and one that names none on no pillar', () => {
    const cases = parseEvalCases([
      negative({ pillars: ['design'] }),
      negative({ id: 'n2', pillars: [] }),
    ])
    expect(casesForPillar(cases, 'design').map((item) => item.id)).toEqual(['n1'])
    expect(casesForPillar(cases, 'correctness')).toEqual([])
  })

  it.each([['design'], [['nope']], [['design', 'design']]])(
    'rejects pillars %j, naming the case',
    (pillars) => {
      expect(() => parseEvalCases([negative({ pillars })])).toThrow(
        'cases[0]: pillars must list distinct pillars of',
      )
    },
  )

  it('rejects pillars on a positive case', () => {
    expect(() => parseEvalCases([positive({ pillars: ['design'] })])).toThrow(
      'cases[0]: pillars is for a negative case',
    )
  })

  it('leaves a focus-only case out of every pillar', () => {
    const focus = [{ point: 'p', expectedStatus: 'holds', reason: 'r' }]
    const cases = parseEvalCases([negative(), negative({ id: 'f1', focusOnly: true, focus })])
    expect(cases[1]?.focusOnly).toBe(true)
    expect(casesForPillar(cases, 'design').map((item) => item.id)).toEqual(['n1'])
  })

  it('rejects a focus-only case that is not a negative with focus points', () => {
    const focus = [{ point: 'p', expectedStatus: 'holds', reason: 'r' }]
    expect(() => parseEvalCases([negative({ focusOnly: true })])).toThrow(
      'a focusOnly case is a negative with focus points',
    )
    expect(() => parseEvalCases([positive({ focusOnly: true, focus })])).toThrow(
      'a focusOnly case is a negative with focus points',
    )
    expect(() => parseEvalCases([negative({ focusOnly: 'yes', focus })])).toThrow(
      'focusOnly must be a boolean',
    )
    expect(parseEvalCases([negative({ focusOnly: false })])[0]?.focusOnly).toBeUndefined()
  })
})
