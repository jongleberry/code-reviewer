import { describe, expect, it } from 'vitest'

import { priceUsage } from '../../harness/pricing.mts'
import { renderFocus } from './focus-render.mts'
import { scoreFocusCase, summarizeFocus } from './focus-score.mts'
import { sumCosts, type ModelUsage, type Usage } from './usage.mts'
import { renderCostTable, summarizeUsage } from './usage-summary.mts'
import { renderSelection } from './selection-score.mts'
import { byStep, totalLabel } from '../run/report-usage.mts'

const row = (over: Partial<ModelUsage> = {}): ModelUsage => ({
  inputTokens: 1000,
  outputTokens: 1000,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  costUsd: null,
  ...over,
})
const usage = (over: Partial<Usage> = {}): Usage => ({
  costUsd: null,
  turns: 1,
  durationMs: null,
  inputTokens: null,
  outputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  byModel: {},
  ...over,
})
const known = usage({ costUsd: 0.2 })
const unknown = usage()
const zero = usage({ costUsd: 0 })

describe('sumCosts', () => {
  it.each([
    { name: 'priced then unpriced', list: [known, unknown], costUsd: 0.2, partial: true },
    { name: 'unpriced then priced', list: [unknown, known], costUsd: 0.2, partial: true },
    {
      name: 'a partial input from a merged attempt',
      list: [{ ...known, partialCost: true as const }],
      costUsd: 0.2,
      partial: true,
    },
    { name: 'a real zero', list: [zero], costUsd: 0, partial: false },
    {
      name: 'a real zero beside an unpriced call',
      list: [zero, unknown],
      costUsd: 0,
      partial: true,
    },
    { name: 'an absent record', list: [known, null], costUsd: 0.2, partial: false },
    { name: 'only absent records', list: [null], costUsd: null, partial: false },
    { name: 'all known', list: [known, known], costUsd: 0.4, partial: false },
    { name: 'all unknown', list: [unknown, unknown], costUsd: null, partial: false },
  ])('$name', ({ list, costUsd, partial }) => {
    const total = sumCosts(list)
    if (costUsd === null) expect(total.costUsd).toBeNull()
    else expect(total.costUsd).toBeCloseTo(costUsd)
    expect(total.partialCost).toBe(partial ? true : undefined)
  })
})

describe('summarizeUsage', () => {
  it.each([
    { name: 'priced then unpriced', list: [known, unknown], partial: true },
    { name: 'unpriced then priced', list: [unknown, known], partial: true },
    { name: 'a partial input', list: [{ ...known, partialCost: true as const }], partial: true },
    { name: 'a real zero', list: [zero], partial: false },
    { name: 'all known', list: [known, known], partial: false },
    { name: 'all unknown', list: [unknown, unknown], partial: false },
  ])('marks $name', ({ list, partial }) => {
    expect(summarizeUsage(list).partialCost).toBe(partial ? true : undefined)
  })

  it('keeps all-unknown costs unknown and a partial total labeled in the table', () => {
    expect(summarizeUsage([unknown]).totalCostUsd).toBeNull()
    const table = renderCostTable([{ pillar: 'x', usage: summarizeUsage([known, unknown]) }])
    expect(table).toContain('| x | 2 | $0.20 (partial) | $0.20 (partial) |')
  })

  it('has no usage records to mark when there are none', () => {
    expect(summarizeUsage([]).partialCost).toBeUndefined()
  })
})

describe('priceUsage', () => {
  const prices = { priced: { input: 1, cachedInput: 0, output: 1 } }
  const models = (byModel: Record<string, ModelUsage>) => usage({ byModel })

  it.each([
    { name: 'priced then unpriced', ids: ['priced', 'other'] },
    { name: 'unpriced then priced', ids: ['other', 'priced'] },
  ])('marks an estimate partial for $name', ({ ids }) => {
    const byModel = Object.fromEntries(ids.map((id) => [id, row()]))
    const priced = priceUsage(models(byModel), 'priced', prices)
    expect(priced).toMatchObject({ costUsd: 0.002, estimated: true, partialCost: true })
  })

  it('keeps an estimate complete when every model has a price', () => {
    const priced = priceUsage(models({ priced: row() }), 'priced', prices)
    expect(priced.costUsd).toBeCloseTo(0.002)
    expect(priced.partialCost).toBeUndefined()
  })

  it('leaves usage with no price unknown and unmarked', () => {
    const priced = priceUsage(models({ other: row() }), 'other', prices)
    expect(priced).toMatchObject({ costUsd: null })
    expect(priced.partialCost).toBeUndefined()
  })
})

describe('report steps', () => {
  const input = (...pillars: Usage[]) =>
    ({
      skillSelection: { usage: null },
      pillars: pillars.map((one) => ({ usage: one, failedAttempts: [] })),
    }) as unknown as Parameters<typeof byStep>[0]

  it.each([
    { name: 'priced then unpriced with no rows', list: [known, unknown], partial: true },
    { name: 'unpriced then priced', list: [unknown, known], partial: true },
    { name: 'all known', list: [known, known], partial: false },
  ])('marks the pillar step for $name', ({ list, partial }) => {
    const pillars = byStep(input(...list)).find((one) => one.name === 'pillars')
    expect(pillars?.partialCost).toBe(partial ? true : undefined)
  })

  it('labels the total unknown when a recorded call has no rows', () => {
    const steps = byStep(input(known, unknown))
    expect(totalLabel({ usageByModel: steps }, '$0.20')).toBe('unknown ($0.20 known)')
    expect(totalLabel({ usageByModel: byStep(input(known)) }, '$0.20')).toBe('$0.20')
  })
})

describe('benchmark summaries', () => {
  const raw = (cost: Usage | undefined) => ({ answers: [], findings: [], usage: cost })

  it('marks focus case and total costs partial', () => {
    const partial = scoreFocusCase('a', [], raw({ ...known, partialCost: true }) as never)
    const complete = scoreFocusCase('b', [], raw(known) as never)
    expect(partial.partialCost).toBe(true)
    expect(complete.partialCost).toBeUndefined()
    const summary = summarizeFocus([partial], [known, unknown])
    expect(summary).toMatchObject({ costUsd: 0.2, partialCost: true })
    expect(summarizeFocus([complete], [known]).partialCost).toBeUndefined()
    const text = renderFocus([partial, complete], summary, { models: [], total: [] } as never)
    expect(text).toContain('- Cost: $0.20 (partial)')
    expect(text).toContain('| a | 0 of 0 | 0 | $0.20 (partial) | pass |')
    expect(text).toContain('| b | 0 of 0 | 0 | $0.20 | pass |')
  })

  it('rescores a result saved before models were recorded, keeping an unknown cost unknown', () => {
    const { byModel: _, ...old } = unknown
    const score = scoreFocusCase('old', [], raw(old as Usage) as never)
    expect(score.costUsd).toBeNull()
    expect(score.partialCost).toBeUndefined()
    const { byModel: __, ...oldKnown } = known
    expect(scoreFocusCase('old', [], raw(oldKnown as Usage) as never).costUsd).toBe(0.2)
  })

  it('marks the selection cost partial', () => {
    const models = { models: [], total: [] } as never
    expect(renderSelection([], summaryOf(), [known, unknown], models)).toContain('$0.20 (partial)')
    expect(renderSelection([], summaryOf(), [known], models)).not.toContain('(partial)')
  })
})

function summaryOf() {
  return {
    cases: 0,
    attempts: 0,
    hits: 0,
    hitRate: null,
    meanSelected: null,
    errors: 0,
    notRun: 0,
    unwanted: null,
    skills: [],
  } as never
}
