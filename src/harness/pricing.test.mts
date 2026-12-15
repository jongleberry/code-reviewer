import { describe, expect, it } from 'vitest'
import { addUsage } from '../review/benchmark/usage.mts'
import { renderModelTable, summarizeModels } from '../review/benchmark/usage-summary.mts'
import { parseModels } from '../review/rules/models-parse.mts'
import { readAgyResult } from './agy-output.mts'
import { codexUsage } from './codex-usage.mts'
import { priceUsage } from './pricing.mts'

const prices = { test: { input: 1, cachedInput: 0.05, output: 5, cacheWrite: 2 } }

describe.each(['codex', 'agy'])('%s pricing', (harness) => {
  it.each([
    { name: 'reported', reported: 0, prices, expected: 0, label: '$0.00' },
    {
      name: 'estimated',
      reported: undefined,
      prices,
      expected: 0.15,
      label: '$0.15 (API-equivalent)',
    },
    { name: 'unknown', reported: undefined, prices: {}, expected: null, label: 'unknown' },
  ])('$name cost', ({ reported, prices: table, expected, label }) => {
    const event = {
      total_cost_usd: reported,
      type: 'turn.completed',
      usage: {
        input_tokens: harness === 'codex' ? 600000 : 100000,
        output_tokens: 1000,
        cached_input_tokens: 500000,
        cache_read_tokens: 500000,
        cache_creation_input_tokens: 10000,
        cache_write_input_tokens: 10000,
      },
    }
    const stdout = JSON.stringify(event)
    const raw =
      harness === 'codex' ? codexUsage(stdout, 'test') : readAgyResult(stdout, 'step', 'test').usage
    const usage = priceUsage(raw, 'test', table)
    expect(usage.costUsd).toBe(expected)
    expect(usage.estimated).toBe(expected === 0.15 ? true : undefined)
    expect(renderModelTable([{ name: 'step', models: summarizeModels([usage]) }])).toContain(
      `| step | test | 1 | 610,000 | 1,000 | ${label} |`,
    )
  })
})

it('validates model prices at the machine config key', () => {
  const problems: string[] = []
  expect(parseModels({ prices }, 'machine.models', problems)).toEqual({ prices })
  expect(
    parseModels({ prices: { test: { ...prices.test, input: -1 } } }, 'machine.models', problems),
  ).toBeUndefined()
  expect(problems.join()).toContain('machine.models.prices.test.input')
})

it.each([[], { '': {} }, { test: null }])('rejects malformed model prices %j', (invalid) => {
  const problems: string[] = []
  expect(parseModels({ prices: invalid }, 'machine.models', problems)).toBeUndefined()
  expect(problems.join()).toContain('machine.models.prices')
})

it('estimates aggregate tokens but leaves incomplete usage unknown', () => {
  const usage = readAgyResult(
    '{"usage":{"input_tokens":1000000,"output_tokens":0}}',
    'step',
    'test',
  ).usage
  expect(priceUsage({ ...usage, byModel: {} }, 'test', prices).costUsd).toBe(1)
  expect(
    priceUsage({ ...usage, byModel: {}, outputTokens: null }, 'test', prices).costUsd,
  ).toBeNull()
})

it('keeps estimates across retries and the known subtotal for a partially priced call', () => {
  const raw = readAgyResult(
    '{"usage":{"input_tokens":1000000,"output_tokens":0}}',
    'step',
    'test',
  ).usage
  const estimated = priceUsage(raw, 'test', prices)
  expect(addUsage(estimated, estimated)).toMatchObject({
    costUsd: 2,
    estimated: true,
    byModel: { test: { estimated: true, costUsd: 2 } },
  })
  const other = readAgyResult(
    '{"usage":{"input_tokens":500,"output_tokens":0}}',
    'step',
    'other',
  ).usage
  const partial = priceUsage(
    { ...raw, byModel: { ...raw.byModel, ...other.byModel } },
    'test',
    prices,
  )
  expect(partial).toMatchObject({
    costUsd: 1,
    estimated: true,
    byModel: { other: { costUsd: null } },
  })
})
