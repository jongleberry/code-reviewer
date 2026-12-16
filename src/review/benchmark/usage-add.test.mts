import { describe, expect, it } from 'vitest'

import { addUsage } from './usage.mts'

import { renderCostTable, summarizeUsage } from './usage-summary.mts'

describe('addUsage', () => {
  const model = {
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    costUsd: 0.1,
  }
  const one = {
    costUsd: 0.2,
    turns: 1,
    durationMs: 10,
    inputTokens: 5,
    outputTokens: 1,
    cacheReadTokens: null,
    cacheCreationTokens: null,
    byModel: { haiku: model },
  }

  const unknown = { ...one, costUsd: null, byModel: {} }

  it.each([
    { other: unknown, expected: 0.2, partial: true },
    { other: { ...one, costUsd: 0 }, expected: 0.2, partial: false },
    { other: { ...one, costUsd: 0.3 }, expected: 0.5, partial: false },
    { other: null, expected: 0.2, partial: false },
  ])('counts $other in either order', ({ other, expected, partial }) => {
    for (const total of [addUsage(one, other), addUsage(other, one)]) {
      expect(total?.costUsd).toBeCloseTo(expected)
      expect(total?.partialCost).toBe(partial ? true : undefined)
    }
  })

  it('keeps a known zero partial through later attempts', () => {
    const zero = { ...one, costUsd: 0 }
    for (const total of [addUsage(zero, unknown), addUsage(unknown, zero)]) {
      expect(total).toMatchObject({ costUsd: 0, partialCost: true })
      expect(addUsage(total, one)).toMatchObject({ costUsd: 0.2, partialCost: true })
      expect(addUsage(one, total)).toMatchObject({ costUsd: 0.2, partialCost: true })
    }
    expect(addUsage(unknown, unknown)?.costUsd).toBeNull()
  })

  it('labels both cost columns when a coverage group has no price', () => {
    const total = addUsage(one, unknown)
    if (!total) throw new Error('Missing merged usage')
    const table = renderCostTable([{ pillar: 'coverage', usage: summarizeUsage([total]) }])
    expect(table).toContain('| coverage | 1 | $0.20 (partial) | $0.20 (partial) |')
  })

  it('returns the other side when one is missing', () => {
    expect(addUsage(null, one)).toBe(one)
    expect(addUsage(one, null)).toBe(one)
    expect(addUsage(null, null)).toBeNull()
  })

  it.each([
    { aggregate: null, expected: 0.3 },
    { aggregate: 0, expected: 0 },
    { aggregate: 0.4, expected: 0.4 },
  ])(
    'uses the known cost before merging when the aggregate is $aggregate',
    ({ aggregate, expected }) => {
      const attempt = {
        ...one,
        costUsd: aggregate,
        byModel: {
          haiku: model,
          opus: { ...model, costUsd: 0.2 },
          unknown: { ...model, costUsd: null },
        },
      }
      expect(addUsage(attempt, null)?.partialCost).toBe(aggregate === null ? true : undefined)
      expect(addUsage(attempt, null)?.costUsd).toBeCloseTo(expected)
      expect(addUsage(attempt, one)?.costUsd).toBeCloseTo(expected + 0.2)
      expect(addUsage(one, attempt)?.costUsd).toBeCloseTo(expected + 0.2)
    },
  )

  it('sums fields and per-model usage, keeping null only when both are null', () => {
    const two = {
      ...one,
      costUsd: 0.01,
      cacheReadTokens: 7,
      durationMs: null,
      byModel: { haiku: model, opus: model },
    }
    const total = addUsage(one, two)
    expect(total).toMatchObject({
      turns: 2,
      inputTokens: 10,
      cacheReadTokens: 7,
      cacheCreationTokens: null,
    })
    expect(total?.costUsd).toBeCloseTo(0.21)
    expect(total?.durationMs).toBe(10)
    expect(total?.byModel.haiku).toMatchObject({ inputTokens: 2, cacheReadTokens: null })
    expect(total?.byModel.haiku?.costUsd).toBeCloseTo(0.2)
    expect(total?.byModel.opus).toBe(model)
  })
})
