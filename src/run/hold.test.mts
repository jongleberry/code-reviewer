import { describe, expect, it } from 'vitest'

import { DEFAULT_RUN } from '../review/rules/run-parse.mts'
import { holdDecision, type HoldFacts } from './hold.mts'
import type { Released } from './released.mts'

const CLEAN: HoldFacts = {
  questions: 0,
  flags: [],
  files: 3,
  lines: 40,
  truncated: [],
  riskyPaths: [],
  partial: [],
  authMode: 'app',
  tooLong: [],
}

const names = (facts: Partial<HoldFacts>, settings = DEFAULT_RUN) =>
  holdDecision({ ...CLEAN, ...facts }, settings).held.map((held) => held.rule)

const hold = (kind: string) => ({ kind, action: 'hold' as const })
const notify = (kind: string) => ({ kind, action: 'notify' as const })

describe('holdDecision', () => {
  it('holds nothing for a small, clean review under the App', () => {
    expect(holdDecision(CLEAN, DEFAULT_RUN).held).toEqual([])
  })

  it('holds on an open question', () => {
    expect(names({ questions: 2 })).toEqual(['unclear-intent'])
  })

  it('holds on a hold flag, naming each kind once, and not without one', () => {
    expect(names({ flags: [] })).toEqual([])
    expect(
      holdDecision(
        { ...CLEAN, flags: [hold('irreversible'), hold('design'), hold('design')] },
        DEFAULT_RUN,
      ).held,
    ).toEqual([{ rule: 'flagged', why: '3 flag(s): irreversible, design' }])
  })

  it('does not hold on notify flags, and names only the hold flags when mixed', () => {
    expect(names({ flags: [notify('architecture'), notify('trade-off')] })).toEqual([])
    expect(
      holdDecision({ ...CLEAN, flags: [notify('architecture'), hold('irreversible')] }, DEFAULT_RUN)
        .held,
    ).toEqual([{ rule: 'flagged', why: '1 flag(s): irreversible' }])
  })

  it('keeps unclear-intent as it was, and flagged separate from it', () => {
    expect(DEFAULT_RUN.rules['unclear-intent']).toBe(true)
    expect(names({ questions: 1, flags: [hold('design')] })).toEqual(['unclear-intent', 'flagged'])
    const off = { ...DEFAULT_RUN, rules: { ...DEFAULT_RUN.rules, 'unclear-intent': false } }
    expect(names({ questions: 1 }, off)).toEqual([])
    expect(names({ questions: 1, flags: [hold('design')] }, off)).toEqual(['flagged'])
    const unflagged = { ...DEFAULT_RUN, rules: { ...DEFAULT_RUN.rules, flagged: false } }
    expect(names({ flags: [hold('design')] }, unflagged)).toEqual([])
  })

  it('holds on more files or more lines than the limits, and not at the limit', () => {
    expect(names({ files: 51 })).toEqual(['large-change'])
    expect(names({ lines: 1001 })).toEqual(['large-change'])
    expect(names({ files: 50, lines: 1000 })).toEqual([])
  })

  it('holds a change that was cut short, however small', () => {
    const held = holdDecision({ ...CLEAN, truncated: ['diff skipped'] }, DEFAULT_RUN).held
    expect(held).toEqual([{ rule: 'large-change', why: 'cut short: diff skipped' }])
  })

  it('holds on risky paths and names at most five, then how many more', () => {
    const riskyPaths = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => `${name}/auth.ts`)
    const [held] = holdDecision({ ...CLEAN, riskyPaths }, DEFAULT_RUN).held
    expect(held).toEqual({
      rule: 'risky-change',
      why: 'touches a/auth.ts, b/auth.ts, c/auth.ts, d/auth.ts, e/auth.ts and 2 more',
    })
  })

  it('names every path when there are five or fewer', () => {
    expect(holdDecision({ ...CLEAN, riskyPaths: ['a/auth.ts'] }, DEFAULT_RUN).held[0]?.why).toBe(
      'touches a/auth.ts',
    )
  })

  it('holds on a partial failure and on the local gh login', () => {
    expect(names({ partial: ['pillar security failed'] })).toEqual(['partial-failure'])
    expect(names({ authMode: 'gh' })).toEqual(['not-app-identity'])
  })

  it('holds on posted text the post would refuse', () => {
    expect(names({ tooLong: ['body'] })).toEqual(['text-too-long'])
  })

  it('lists every matching rule in a fixed order', () => {
    expect(names({ authMode: 'gh', questions: 1, files: 99, riskyPaths: ['x'] })).toEqual([
      'unclear-intent',
      'large-change',
      'risky-change',
      'not-app-identity',
    ])
  })

  it('skips a rule that is switched off and uses configured limits', () => {
    const off = { ...DEFAULT_RUN, rules: { ...DEFAULT_RUN.rules, 'not-app-identity': false } }
    expect(names({ authMode: 'gh' }, off)).toEqual([])
    const small = { ...DEFAULT_RUN, largeChange: { files: 2, lines: 10, regrowth: 1.5 } }
    expect(names({ files: 3 }, small)).toEqual(['large-change'])
  })

  describe('after a person released a hold', () => {
    const head = 'b'.repeat(40)
    const big = { ...CLEAN, files: 669, lines: 9000 }
    const at = { head, files: 669, lines: 9000 }
    const decide = (facts: Partial<HoldFacts>, released: Released) =>
      holdDecision({ ...big, ...facts }, DEFAULT_RUN, released)

    it('skips a released large-change under 1.5x the released size, and says so', () => {
      const decision = decide({ files: 700, lines: 9500 }, { 'large-change': at })
      expect(decision.held).toEqual([])
      expect(decision.released).toEqual([
        'large-change released at bbbbbbbbbbbb (669 files, 9000 lines); now 700 files, 9500 lines, within 1.5x',
      ])
    })

    it('holds again past 1.5x the released files or lines, and at exactly 1.5x does not', () => {
      expect(decide({ files: 1003 }, { 'large-change': at }).held).toEqual([])
      const files = decide({ files: 1004 }, { 'large-change': at })
      expect(files.held.map((held) => held.rule)).toEqual(['large-change'])
      expect(files.held[0]?.why).toContain('grew past 1.5x the 669 files or 9000 lines')
      expect(decide({ lines: 13501 }, { 'large-change': at }).held).toHaveLength(1)
      expect(decide({ lines: 13500 }, { 'large-change': at }).held).toEqual([])
    })

    it('uses the configured regrowth factor', () => {
      const settings = { ...DEFAULT_RUN, largeChange: { ...DEFAULT_RUN.largeChange, regrowth: 2 } }
      const facts = { ...big, files: 1100 }
      expect(holdDecision(facts, settings, { 'large-change': at }).held).toEqual([])
    })

    it('keeps a cut-short hold released, as a rule with no size', () => {
      const facts = { ...CLEAN, truncated: ['diff skipped'] }
      const released = { 'large-change': { head, files: 10, lines: 10 } }
      expect(holdDecision(facts, DEFAULT_RUN, released).held).toEqual([])
    })

    it('keeps a released risky-change and not-app-identity released', () => {
      const released: Released = { 'risky-change': at, 'not-app-identity': at }
      const facts = { ...CLEAN, riskyPaths: ['a/auth.ts'], authMode: 'gh' }
      const decision = holdDecision(facts as HoldFacts, DEFAULT_RUN, released)
      expect(decision.held).toEqual([])
      expect(decision.released).toEqual([
        'risky-change released at bbbbbbbbbbbb',
        'not-app-identity released at bbbbbbbbbbbb',
      ])
    })

    it('still holds every rule that was not released', () => {
      const decision = decide(
        { questions: 1, flags: [hold('design')], riskyPaths: ['x'] },
        {
          'large-change': at,
        },
      )
      expect(decision.held.map((held) => held.rule)).toEqual([
        'unclear-intent',
        'flagged',
        'risky-change',
      ])
    })

    it('never carries a per-run rule, even if handed one', () => {
      const wrong = {
        'unclear-intent': at,
        flagged: at,
        'partial-failure': at,
        'text-too-long': at,
      } as Released
      const facts = {
        ...CLEAN,
        questions: 1,
        flags: [hold('design')],
        partial: ['pillar x failed'],
        tooLong: ['body'],
      }
      expect(holdDecision(facts, DEFAULT_RUN, wrong).held.map((held) => held.rule)).toEqual([
        'unclear-intent',
        'flagged',
        'partial-failure',
        'text-too-long',
      ])
    })
  })
})
