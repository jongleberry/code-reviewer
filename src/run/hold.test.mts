import { describe, expect, it } from 'vitest'

import { DEFAULT_RUN, HOLD_RULES } from '../review/rules/run-parse.mts'
import { holdDecision, type HoldFacts } from './hold.mts'
import type { Released } from './released.mts'

const CLEAN: HoldFacts = {
  questions: 0,
  flags: [],
  truncated: [],
  partial: [],
  incomplete: [],
}

const ALL = { ...DEFAULT_RUN, hold: [...HOLD_RULES] }
const names = (facts: Partial<HoldFacts>, settings = ALL) =>
  holdDecision({ ...CLEAN, ...facts }, settings).held.map((held) => held.rule)

const hold = (kind: string) => ({ kind, action: 'hold' as const })
const notify = (kind: string) => ({ kind, action: 'notify' as const })

describe('holdDecision', () => {
  it('holds nothing for a clean review under the App', () => {
    expect(holdDecision(CLEAN, ALL).held).toEqual([])
  })

  it('holds an incomplete review with the built-in rule, even when no rule is configured', () => {
    const incomplete = [
      'correctness too-large: cut',
      'unread patches (1 of 1): /run/diff/0003.patch',
    ]
    expect(holdDecision({ ...CLEAN, incomplete }, DEFAULT_RUN).held).toEqual([
      { rule: 'incomplete', why: incomplete.join('; ') },
    ])
    expect(names({ incomplete: [] })).toEqual([])
  })

  it('never carries an incomplete hold to a later head, even after a person posted it', () => {
    const decision = holdDecision({ ...CLEAN, incomplete: ['x'] }, DEFAULT_RUN, {
      'cut-short': { head: 'a'.repeat(40) },
    })
    expect(decision.held.map((held) => held.rule)).toEqual(['incomplete'])
  })

  it('holds on an open question', () => {
    expect(names({ questions: 2 })).toEqual(['unclear-intent'])
  })

  it('holds on a hold flag, naming each kind once, and not without one', () => {
    expect(names({ flags: [] })).toEqual([])
    expect(
      holdDecision({ ...CLEAN, flags: [hold('irreversible'), hold('design'), hold('design')] }, ALL)
        .held,
    ).toEqual([{ rule: 'flagged', why: '3 flag(s): irreversible, design' }])
  })

  it('does not hold on notify flags, and names only the hold flags when mixed', () => {
    expect(names({ flags: [notify('architecture'), notify('trade-off')] })).toEqual([])
    expect(
      holdDecision({ ...CLEAN, flags: [notify('architecture'), hold('irreversible')] }, ALL).held,
    ).toEqual([{ rule: 'flagged', why: '1 flag(s): irreversible' }])
  })

  it('reports every match by default and holds only listed rules', () => {
    const facts = {
      ...CLEAN,
      questions: 1,
      flags: [hold('design')],
      partial: ['failed'],
      truncated: ['short'],
    }
    expect(holdDecision(facts, DEFAULT_RUN)).toEqual({
      held: [],
      released: [],
      attention: [
        'unclear-intent: 1 open question(s) need an answer',
        'flagged: 1 flag(s): design',
        'cut-short: short',
        'partial-failure: failed',
      ],
    })
    expect(names(facts, { ...DEFAULT_RUN, hold: ['flagged'] })).toEqual(['flagged'])
  })

  it('holds a review whose read was cut short, and never for size alone', () => {
    const held = holdDecision({ ...CLEAN, truncated: ['diff skipped'] }, ALL).held
    expect(held).toEqual([{ rule: 'cut-short', why: 'diff skipped' }])
    expect(holdDecision(CLEAN, ALL).held).toEqual([])
  })

  describe('after a person released a hold', () => {
    const head = 'b'.repeat(40)
    const at = { head }
    const decide = (facts: Partial<HoldFacts>, released: Released) =>
      holdDecision({ ...CLEAN, ...facts }, ALL, released)

    it('keeps a released cut-short hold released, and says so', () => {
      const decision = decide({ truncated: ['diff skipped'] }, { 'cut-short': at })
      expect(decision.held).toEqual([])
      expect(decision.attention).toEqual(['cut-short: diff skipped'])
      expect(decision.released).toEqual(['cut-short released at bbbbbbbbbbbb'])
    })

    it('still holds every rule that was not released', () => {
      const decision = decide({ questions: 1, flags: [hold('design')] }, { 'cut-short': at })
      expect(decision.held.map((held) => held.rule)).toEqual(['unclear-intent', 'flagged'])
    })

    it('never carries a per-run rule, even if handed one', () => {
      const wrong = {
        'unclear-intent': at,
        flagged: at,
        'partial-failure': at,
      } as Released
      const facts = {
        ...CLEAN,
        questions: 1,
        flags: [hold('design')],
        partial: ['pillar x failed'],
      }
      expect(holdDecision(facts, ALL, wrong).held.map((held) => held.rule)).toEqual([
        'unclear-intent',
        'flagged',
        'partial-failure',
      ])
    })
  })
})
