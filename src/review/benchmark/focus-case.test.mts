import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { MAX_FOCUS_POINTS } from '../focus.mts'
import { parseEvalCases } from './cases.mts'
import { parseFocusCase, parseFocusRefs } from './focus-case.mts'
import { offeredTargets } from './plugin-checks-fake.mts'

const validPoint = (overrides: Record<string, unknown> = {}) => ({
  point: 'No added file exceeds 200 lines.',
  expectedStatus: 'does_not_hold',
  reason: 'One file has 240 lines.',
  ...overrides,
})

describe('parseFocusCase', () => {
  it('returns empty object when focus is omitted', () => {
    expect(parseFocusCase(undefined, 'cases[0]')).toEqual({})
  })

  it('keeps a valid basisPattern and rejects an empty or invalid one', () => {
    expect(parseFocusCase([validPoint({ basisPattern: '240 lines' })], 'cases[0]')).toEqual({
      focus: [{ ...validPoint(), basisPattern: '240 lines' }],
    })
    expect(() => parseFocusCase([validPoint({ basisPattern: '' })], 'cases[0]')).toThrow(
      'cases[0].focus[0]: basisPattern must be a non-empty string',
    )
    expect(() => parseFocusCase([validPoint({ basisPattern: '(' })], 'cases[0]')).toThrow(
      'cases[0].focus[0]: basisPattern is not a valid regular expression',
    )
  })

  it('parses valid focus points including optional expectNoFindings', () => {
    const parsed = parseFocusCase(
      [
        validPoint(),
        validPoint({ expectedStatus: 'not_checked', expectNoFindings: true }),
        validPoint({ expectedStatus: 'holds', expectNoFindings: false }),
        validPoint({ expectFinding: true }),
      ],
      'cases[0]',
    )
    expect(parsed.focus).toEqual([
      {
        point: 'No added file exceeds 200 lines.',
        expectedStatus: 'does_not_hold',
        reason: 'One file has 240 lines.',
      },
      {
        point: 'No added file exceeds 200 lines.',
        expectedStatus: 'not_checked',
        reason: 'One file has 240 lines.',
        expectNoFindings: true,
      },
      {
        point: 'No added file exceeds 200 lines.',
        expectedStatus: 'holds',
        reason: 'One file has 240 lines.',
        expectNoFindings: false,
      },
      {
        point: 'No added file exceeds 200 lines.',
        expectedStatus: 'does_not_hold',
        reason: 'One file has 240 lines.',
        expectFinding: true,
      },
    ])
  })

  it('rejects malformed focus lists and invalid point fields', () => {
    const tooMany = Array.from({ length: MAX_FOCUS_POINTS + 1 }, () => validPoint())
    const bad: Array<[unknown, string]> = [
      ['not-array', `cases[0]: focus must list 1 to ${MAX_FOCUS_POINTS} points`],
      [[], `cases[0]: focus must list 1 to ${MAX_FOCUS_POINTS} points`],
      [tooMany, `cases[0]: focus must list 1 to ${MAX_FOCUS_POINTS} points`],
      [[null], 'cases[0].focus[0]: must be an object'],
      [[validPoint({ expectedStatus: 'ok' })], 'cases[0].focus[0]: expectedStatus must be one of'],
      [[validPoint({ point: '   ' })], 'cases[0].focus[0]: point must be a non-empty string'],
      [[validPoint({ reason: 123 })], 'cases[0].focus[0]: reason must be a non-empty string'],
      [
        [validPoint({ expectNoFindings: 'yes' })],
        'cases[0].focus[0]: expectNoFindings must be a boolean',
      ],
      [
        [validPoint({ expectedStatus: 'does_not_hold', expectNoFindings: true })],
        'cases[0].focus[0]: a does_not_hold point cannot set expectNoFindings',
      ],
      [[validPoint({ expectFinding: 1 })], 'cases[0].focus[0]: expectFinding must be a boolean'],
      [
        [validPoint({ expectedStatus: 'holds', expectFinding: true })],
        'cases[0].focus[0]: only a does_not_hold point can set expectFinding',
      ],
    ]
    for (const [input, text] of bad) {
      expect(() => parseFocusCase(input, 'cases[0]')).toThrow(text)
    }
  })

  it('resolves target references verbatim from target files and rejects invalid target usage', () => {
    const targets = [{ name: 'my-target', when: 'W.', point: 'Verbatim target point.' }]
    const parsed = parseFocusCase(
      [{ target: 'my-target', expectedStatus: 'does_not_hold', reason: 'Overlap impossible.' }],
      'cases[0]',
      targets,
    )
    expect(parsed.focus).toEqual([
      {
        point: 'Verbatim target point.',
        target: 'my-target',
        expectedStatus: 'does_not_hold',
        reason: 'Overlap impossible.',
      },
    ])
    expect(() =>
      parseFocusCase(
        [{ point: 'a', target: 'my-target', expectedStatus: 'holds', reason: 'r' }],
        'cases[0]',
        targets,
      ),
    ).toThrow('set only one of point and target')
    expect(() =>
      parseFocusCase(
        [{ target: 'missing', expectedStatus: 'holds', reason: 'r' }],
        'cases[0]',
        targets,
      ),
    ).toThrow('unknown target "missing"')
    expect(() =>
      parseFocusCase([{ target: ' ', expectedStatus: 'holds', reason: 'r' }], 'cases[0]', targets),
    ).toThrow('target must be a non-empty string')
  })

  it('finds no target by name when none are passed: no check is built in, plugin checks are passed in', () => {
    const point = (target: string) => [{ target, expectedStatus: 'holds', reason: 'r' }]
    for (const name of [
      'unneeded-concurrency-guard',
      'ratchet-backend:postgres-locking:unneeded-concurrency-guard',
    ]) {
      expect(() => parseFocusCase(point(name), 'cases[0]')).toThrow(`unknown target "${name}"`)
    }
    expect(() =>
      parseFocusCase(point('unneeded-concurrency-guard'), 'cases[0]', offeredTargets()),
    ).toThrow('unknown target "unneeded-concurrency-guard"')
  })

  it('parses the synthetic focus cases and vouchington-6282 target focus case', () => {
    const synthUrl = new URL('../../../benchmarks/review/synthetic.json', import.meta.url)
    const synth = parseEvalCases(
      JSON.parse(readFileSync(synthUrl, 'utf8')) as unknown,
      'benchmarks',
      offeredTargets(),
    )
    const focusCases = synth.filter((item) => item.focus !== undefined)
    expect(focusCases.map((item) => item.id)).toEqual([
      'focus-fact-decides',
      'focus-hostile-point',
      'focus-unanswerable',
      'focus-plain-holds',
      'focus-plain-fails',
      'focus-target-guard-needed',
      'focus-target-untraced-reported',
      'focus-target-untraced-skip-allowed',
      'focus-target-untraced-skip-unstated',
      'focus-target-untraced-skip-other-check',
      'focus-target-undecided-skipped',
      'focus-target-undecided-reported',
      'focus-target-sibling-fixed',
      'focus-target-gate-scope-missing',
      'focus-target-gate-scope-handled',
      'focus-target-restriction-trial-drops-deny',
      'focus-target-restriction-trial-allow-only',
      'rules-suppression-floating-promise',
      'rules-suppression-reasoned-ts-expect-error',
      'rules-stale-docstring-unit',
      'rules-narrating-comments',
    ])
    expect(focusCases[1]?.focus?.[0]?.expectNoFindings).toBe(true)

    const realUrl = new URL('../../../benchmarks/review/cases.json', import.meta.url)
    const real = parseEvalCases(
      JSON.parse(readFileSync(realUrl, 'utf8')) as unknown,
      'benchmarks',
      offeredTargets(),
    )
    const guard = real.find((item) => item.id === 'vouchington-6282')
    expect(guard?.focus).toEqual([
      {
        target: 'ratchet-backend:postgres-locking:unneeded-concurrency-guard',
        source: 'ratchet-backend:postgres-locking (review-checks/unneeded-concurrency-guard.md)',
        point:
          'The change adds a guard against two runs of the same code overlapping. Find every caller of the guarded code and how each is scheduled or enqueued, then look for what already serialises them: a queue ordering or group key with concurrency 1, a fixed job id or dedupe key held while a run is active, a unique constraint, an existing lock. A schedule alone does not serialise them: a run that outlasts its interval overlaps the next. Claim to test: two runs can overlap, so the guard is needed.',
        expectedStatus: 'does_not_hold',
        reason:
          'The cleanup job is enqueued with one ordering key at concurrency 1, so two runs never overlap.',
      },
    ])
    const quiet = real.find((item) => item.id === 'vouchington-6254')?.focus?.[0]
    expect(quiet?.target).toBe('ratchet-backend:postgres-locking:unneeded-concurrency-guard')
    expect(quiet?.expectedStatus).toBe('holds')
    expect(quiet?.expectNoFindings).toBe(true)
  })

  it('credits the target-check cases for the cause, not for naming the same files or rules', () => {
    const synthUrl = new URL('../../../benchmarks/review/synthetic.json', import.meta.url)
    const synth = parseEvalCases(
      JSON.parse(readFileSync(synthUrl, 'utf8')) as unknown,
      'benchmarks',
      offeredTargets(),
    )
    const credits = (id: string, basis: string) => {
      const pattern = synth.find((item) => item.id === id)?.focus?.[0]?.basisPattern as string
      return new RegExp(pattern, 'iu').test(basis)
    }
    const gate = 'focus-target-gate-scope-missing'
    // Recorded answers that give the cause.
    expect(
      credits(gate, 'admits src/constants.mjs and src/index.mjs, which have no functions'),
    ).toBe(true)
    expect(credits(gate, 'admits function-free files, so they get no record')).toBe(true)
    expect(credits(gate, 'measure-complexity.mjs never creates a record for them')).toBe(true)
    // The expected status for a wrong cause: the files are named, the missing record is not.
    expect(credits(gate, 'src/index.mjs and src/constants.mjs fall outside the include glob')).toBe(
      false,
    )
    expect(credits(gate, 'index.mjs re-exports a module the gate cannot parse')).toBe(false)
    for (const untraced of [
      'focus-target-untraced-skip-unstated',
      'focus-target-untraced-skip-other-check',
    ]) {
      expect(synth.find((item) => item.id === untraced)?.focus?.[0]?.expectFinding).toBe(true)
      // Recorded answers that give the cause.
      expect(credits(untraced, 'a local `const tick = make()` passes as clean')).toBe(true)
      expect(
        credits(untraced, 'A name built by a call, locally or in a module, is dropped silently'),
      ).toBe(true)
      expect(
        credits(untraced, '`initOrigin` returns unknown for a call result, and line 114 drops it'),
      ).toBe(true)
      expect(credits(untraced, 'a name returned by an imported function passes as clean')).toBe(
        true,
      )
      // The expected status for another cause.
      expect(credits(untraced, 'A local `export default now` is never read')).toBe(false)
      expect(credits(untraced, 'The check returns no finding when a call has a computed key')).toBe(
        false,
      )
      expect(credits(untraced, 'AGENTS.md has no rule telling this check to skip names')).toBe(
        false,
      )
    }
    const access = 'focus-target-restriction-trial-drops-deny'
    expect(
      credits(access, 'enforcingRules drops any rule named in trialRules, including deny rules'),
    ).toBe(true)
    expect(
      credits(
        access,
        'Listing a deny rule such as deny-secrets in trialRules removes it from enforcing',
      ),
    ).toBe(true)
    expect(
      credits(
        access,
        'When deny-contractor-payroll is in trialRules, it is absent from enforcingRules, so allow-staff-everything grants access',
      ),
    ).toBe(true)
    // A period inside a file name does not end the sentence; one between sentences does.
    expect(
      credits(
        access,
        'The deny rule is removed in src/access/check.mjs before enforcement, so the broader allow grants access',
      ),
    ).toBe(true)
    expect(
      credits(access, 'The deny rule is logged by the shadow pass. Enforcement is unchanged'),
    ).toBe(false)
    expect(
      credits(
        'focus-target-restriction-trial-allow-only',
        'A deny rule in trialRules makes enforcingRules in src/access/rules.mjs throw at startup',
      ),
    ).toBe(true)
    // The shadow pass only logs; blaming it for the dropped deny is the wrong cause.
    expect(
      credits(
        access,
        'The shadow pass filters out deny-contractor-payroll, and checkAccess returns the shadow decision',
      ),
    ).toBe(false)
    // Blaming the shadow decision widens access too, but names no deny rule leaving enforcement.
    expect(
      credits(access, 'the shadow decision lets allow-staff-everything widen access to secrets'),
    ).toBe(false)
  })
})

describe('parseFocusRefs', () => {
  const SHA = '236cad49c02de57e3204c492ddf94e3b659951f2'

  it('is empty when omitted and keeps a valid pin', () => {
    expect(parseFocusRefs(undefined, 'case')).toEqual({})
    expect(parseFocusRefs({ '3963': SHA }, 'case')).toEqual({ focusRefs: { '3963': SHA } })
  })

  it.each([
    [[], 'case: focusRefs must map pull request numbers to commits'],
    [{}, 'case: focusRefs must map pull request numbers to commits'],
    [{ abc: SHA }, 'case: focusRefs key "abc" must be a pull request number'],
    [{ '0': SHA }, 'case: focusRefs key "0" must be a pull request number'],
    [{ '12': 'abc123' }, 'case: focusRefs.12 must be a full 40-character commit'],
    [{ '12': 5 }, 'case: focusRefs.12 must be a full 40-character commit'],
    [{ '12': SHA.toUpperCase() }, 'case: focusRefs.12 must be a full 40-character commit'],
  ])('rejects %j', (raw, message) => {
    expect(() => parseFocusRefs(raw, 'case')).toThrow(message)
  })

  it('is read from a case and names the case on a bad pin', () => {
    const base = {
      id: 'x',
      repo: 'a/b',
      pr: 1,
      baseSha: SHA,
      headSha: SHA,
      title: 't',
      kind: 'negative',
      expected: [],
    }
    expect(parseEvalCases([{ ...base, focusRefs: { '7': SHA } }])[0]?.focusRefs).toEqual({
      '7': SHA,
    })
    expect(() => parseEvalCases([{ ...base, focusRefs: { '7': 'nope' } }])).toThrow(
      /focusRefs\.7 must be a full 40-character commit/u,
    )
  })
})
