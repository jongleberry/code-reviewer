/** One model's share of a run: the main model and every subagent model are listed separately. */
export type ModelUsage = {
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  cacheCreationTokens: number | null
  estimated?: true
  costUsd: number | null
}

/** Cost and size of one headless run; a field is null when the result event lacks it. */
export type Usage = {
  /** costUsd includes only the known spend across attempts. */
  partialCost?: true
  estimated?: true
  costUsd: number | null
  turns: number | null
  durationMs: number | null
  inputTokens: number | null
  outputTokens: number | null
  cacheReadTokens: number | null
  cacheCreationTokens: number | null
  /** Per model id, from the result's `modelUsage`; `{}` when absent. Results saved earlier have none. */
  byModel: Record<string, ModelUsage>
}

const plus = (a: number | null, b: number | null) =>
  a === null && b === null ? null : (a ?? 0) + (b ?? 0)

// Results saved before models were recorded have no `byModel`.
const rowsOf = (usage: Usage): ModelUsage[] => Object.values(usage.byModel ?? {})

// Once attempts are merged, an aggregate from one can mask model-only costs from another.
export function knownCost(usage: Usage | null): number | null {
  if (usage === null) return null
  if (usage.costUsd !== null) return usage.costUsd
  return rowsOf(usage).reduce<number | null>((sum, model) => plus(sum, model.costUsd), null)
}

export function incomplete(usage: Usage): boolean {
  return (
    usage.partialCost === true ||
    (usage.costUsd === null &&
      (rowsOf(usage).length === 0 || rowsOf(usage).some((row) => row.costUsd === null)))
  )
}

/** The known spend of several calls, marked partial when a recorded call has no full price; an absent record adds nothing. */
export function sumCosts(usages: ReadonlyArray<Usage | null>): {
  costUsd: number | null
  partialCost?: true
} {
  const recorded = usages.filter((usage): usage is Usage => usage !== null)
  const costUsd = recorded.reduce<number | null>((sum, usage) => plus(sum, knownCost(usage)), null)
  return {
    costUsd,
    ...(costUsd !== null && recorded.some(incomplete) && { partialCost: true as const }),
  }
}

/** The usage of two calls counted as one, such as a failed attempt and its retry. */
export function addUsage(a: Usage | null, b: Usage | null): Usage | null {
  if (a === null || b === null) {
    const usage = a ?? b
    if (usage?.costUsd !== null) return usage
    const costUsd = knownCost(usage)
    return {
      ...usage,
      costUsd,
      ...(costUsd !== null && incomplete(usage) && { partialCost: true as const }),
    }
  }
  const byModel: Record<string, ModelUsage> = { ...a.byModel }
  for (const [model, used] of Object.entries(b.byModel)) {
    const prior = byModel[model]
    byModel[model] =
      prior === undefined
        ? used
        : {
            ...((prior.estimated || used.estimated) && { estimated: true as const }),
            inputTokens: plus(prior.inputTokens, used.inputTokens),
            outputTokens: plus(prior.outputTokens, used.outputTokens),
            cacheReadTokens: plus(prior.cacheReadTokens, used.cacheReadTokens),
            cacheCreationTokens: plus(prior.cacheCreationTokens, used.cacheCreationTokens),
            costUsd:
              prior.costUsd === null || used.costUsd === null ? null : prior.costUsd + used.costUsd,
          }
  }
  const costUsd = plus(knownCost(a), knownCost(b))
  return {
    ...((a.estimated || b.estimated) && { estimated: true as const }),
    costUsd,
    ...(costUsd !== null && (incomplete(a) || incomplete(b)) && { partialCost: true as const }),
    turns: plus(a.turns, b.turns),
    durationMs: plus(a.durationMs, b.durationMs),
    inputTokens: plus(a.inputTokens, b.inputTokens),
    outputTokens: plus(a.outputTokens, b.outputTokens),
    cacheReadTokens: plus(a.cacheReadTokens, b.cacheReadTokens),
    cacheCreationTokens: plus(a.cacheCreationTokens, b.cacheCreationTokens),
    byModel,
  }
}
