import { describe, expect, it } from 'vitest'

import type { RunFacts } from './facts.mts'
import { runLine } from './output.mts'
import { reviewFields } from './stage-fields.mts'

const facts = (friction: RunFacts['friction']): RunFacts => ({
  questions: 0,
  friction,
  flags: [],
  reviewId: null,
  fallbacks: [],
  partial: [],
  incomplete: [],
  truncated: [],
  tokens: { input: 1, output: 1 },
})

const summary = { verdict: 'Approve', findings: {}, costUsd: 0.1, mode: 'full' }

describe('the friction a run prints', () => {
  it('is empty on every line unless a step reported some', () => {
    expect(runLine('noop', 11, {}).friction).toEqual([])
    expect(reviewFields({}, summary, facts([])).friction).toEqual([])
  })

  it('carries each row as {step, kind, what}', () => {
    const rows = [{ step: 'verifier', kind: 'tool-denied' as const, what: 'Read was denied.' }]
    expect(runLine('posted', 0, reviewFields({}, summary, facts(rows))).friction).toEqual(rows)
  })
})
