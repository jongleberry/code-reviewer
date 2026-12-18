import type { HarnessResult } from './types.mts'
import type { StepRan, StepRun } from './runner.mts'
import { addUsage, type ModelUsage, type Usage } from '../review/benchmark/usage.mts'

export type Price = { input: number; cachedInput: number; output: number; cacheWrite?: number }
export type Prices = Record<string, Price>

function estimate(used: ModelUsage, price: Price): number | null {
  if (used.inputTokens === null || used.outputTokens === null) return null
  return (
    (used.inputTokens * price.input +
      (used.cacheReadTokens ?? 0) * price.cachedInput +
      used.outputTokens * price.output +
      (used.cacheCreationTokens ?? 0) * (price.cacheWrite ?? 0)) /
    1_000_000
  )
}

export function priceUsage(usage: Usage, model: string, prices?: Prices): Usage {
  if (usage.costUsd !== null || !prices) return usage
  const entries = Object.entries(usage.byModel)
  if (entries.length === 0) {
    const { inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens, costUsd } = usage
    entries.push([
      model,
      { inputTokens, outputTokens, cacheReadTokens, cacheCreationTokens, costUsd },
    ])
  }
  const byModel = Object.fromEntries(
    entries.map(([id, used]) => {
      const price = Object.hasOwn(prices, id) ? prices[id] : undefined
      if (used.costUsd !== null || !price) return [id, used] as const
      const costUsd = estimate(used, price)
      return [id, costUsd === null ? used : { ...used, costUsd, estimated: true as const }] as const
    }),
  )
  const rows = Object.values(byModel)
  if (!rows.some((row) => row.estimated)) return usage
  return {
    ...usage,
    byModel,
    estimated: true,
    ...(rows.some((row) => row.costUsd === null) && { partialCost: true as const }),
    costUsd: rows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0),
  }
}

export function pricedResult(
  result: HarnessResult,
  ran: StepRan,
  failedUsage: Usage | null,
  prices?: Prices,
): StepRun {
  if (result.partialRules) ran.partialRules = true
  if (result.truncatedReviewInput) ran.truncatedReviewInput = true
  if (result.readsConfined !== undefined) ran.readsConfined = result.readsConfined
  if (result.killedAfterResult) ran.killedAfterResult = true
  const priced = priceUsage(result.usage, ran.model, prices)
  return {
    ...result,
    reportedUsage:
      result.reportedUsage === result.usage
        ? priced
        : result.reportedUsage === null
          ? null
          : priceUsage(result.reportedUsage, ran.model, prices),
    usage: addUsage(failedUsage, priced) as Usage,
    ran,
    failedUsage,
  }
}
