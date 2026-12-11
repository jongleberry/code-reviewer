import { describe, expect, it } from 'vitest'

import { DEFAULT_RUN } from '../review/rules/run-parse.mts'
import { holdDecision, type HoldFacts } from './hold.mts'
import type { Released } from './released.mts'

const CLEAN: HoldFacts = {
  questions: 0,
  flags: [],
  truncated: [],
  partial: [],
  authMode: 'app',
  tooLong: [],
}

const names = (facts: Partial<HoldFacts>, settings = DEFAULT_RUN) =>
  holdDecision({ ...CLEAN, ...facts }, settings).held.map((held) => held.rule)

const hold = (kind: string) => ({ kind, action: 'hold' as const })
const notify = (kind: string) => ({ kind, action: 'notify' as const })

describe('holdDecision', () => {
  it('holds nothing for a clean review under the App', () => {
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

  it('holds a review whose read was cut short, and never for size alone', () => {
    const held = holdDecision({ ...CLEAN, truncated: ['diff skipped'] }, DEFAULT_RUN).held
    expect(held).toEqual([{ rule: 'cut-short', why: 'diff skipped' }])
    expect(holdDecision(CLEAN, DEFAULT_RUN).held).toEqual([])
  })

  it('holds on a partial failure and on the local gh login', () => {
    expect(names({ partial: ['pillar security failed'] })).toEqual(['partial-failure'])
    expect(names({ authMode: 'gh' })).toEqual(['not-app-identity'])
  })

  it('holds on posted text the post would refuse', () => {
    expect(names({ tooLong: ['body'] })).toEqual(['text-too-long'])
  })

  it('lists every matching rule in a fixed order', () => {
    expect(names({ authMode: 'gh', questions: 1, truncated: ['diff skipped'] })).toEqual([
      'unclear-intent',
      'cut-short',
      'not-app-identity',
    ])
  })

  it('skips a rule that is switched off', () => {
    const off = { ...DEFAULT_RUN, rules: { ...DEFAULT_RUN.rules, 'not-app-identity': false } }
    expect(names({ authMode: 'gh' }, off)).toEqual([])
  })

  describe('after a person released a hold', () => {
    const head = 'b'.repeat(40)
    const at = { head }
    const decide = (facts: Partial<HoldFacts>, released: Released) =>
      holdDecision({ ...CLEAN, ...facts }, DEFAULT_RUN, released)

    it('keeps a released cut-short hold released, and says so', () => {
      const decision = decide({ truncated: ['diff skipped'] }, { 'cut-short': at })
      expect(decision.held).toEqual([])
      expect(decision.released).toEqual(['cut-short released at bbbbbbbbbbbb'])
    })

    it('keeps a released not-app-identity released', () => {
      const released: Released = { 'not-app-identity': at }
      const facts: HoldFacts = { ...CLEAN, authMode: 'gh' }
      const decision = holdDecision(facts, DEFAULT_RUN, released)
      expect(decision.held).toEqual([])
      expect(decision.released).toEqual(['not-app-identity released at bbbbbbbbbbbb'])
    })

    it('still holds every rule that was not released', () => {
      const decision = decide(
        { questions: 1, flags: [hold('design')], authMode: 'gh' },
        { 'cut-short': at },
      )
      expect(decision.held.map((held) => held.rule)).toEqual([
        'unclear-intent',
        'flagged',
        'not-app-identity',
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
