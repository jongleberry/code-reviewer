import type { Usage } from '../benchmark/usage.mts'
import { summarizeModels, type ModelTotals } from '../benchmark/usage-summary.mts'
import type { EvidenceReport } from './evidence-types.mts'
import type { ReportData, ReportInput } from './report.mts'

export type StepUsage = {
  name: string
  models: ModelTotals[]
  partialCost?: true
  costUsd?: number | null
}

function present(usages: ReadonlyArray<Usage | null>): Usage[] {
  return usages.filter((usage): usage is Usage => usage !== null)
}

export function evidenceUsages(evidence: EvidenceReport | undefined): Array<Usage | null> {
  return evidence === undefined
    ? []
    : [evidence.usage, ...evidence.failedAttempts.map((attempt) => attempt.usage)]
}

function step(name: string, usages: Array<Usage | null>): StepUsage {
  const recorded = present(usages)
  return {
    name,
    models: summarizeModels(recorded),
    ...(recorded.some((usage) => usage.partialCost) && { partialCost: true as const }),
  }
}

/** Tokens and cost per model for each step of the review. */
export function byStep(input: ReportInput) {
  const pillars = input.pillars.flatMap((pillar) => [
    pillar.usage,
    ...pillar.failedAttempts.map((attempt) => attempt.usage),
  ])
  return [
    step('selection', [input.skillSelection.usage]),
    step('pillars', pillars),
    step('verifier', [input.verifier?.output.usage ?? null]),
    ...(input.followUps === undefined || input.followUps.usage === null
      ? []
      : [step('follow-ups', [input.followUps.usage])]),
    ...(input.learnings?.usage == null ? [] : [step('learnings', [input.learnings.usage])]),
    ...(input.evidence === undefined ? [] : [step('evidence', evidenceUsages(input.evidence))]),
  ]
}

/** A partial model breakdown accounts for only part of a failed call's aggregate cost. */
export function failedReplyCosts(steps: ReportData['usageByModel'] = []) {
  let failedReplies = 0
  let unattributedReplies = 0
  for (const step of steps) {
    // Only failed replies store an aggregate on the usage entry. A null total can still have model costs.
    if (step.name !== 'replies' || step.costUsd === undefined) continue
    const attributed = step.models.reduce((sum, model) => sum + (model.costUsd ?? 0), 0)
    const amount = step.costUsd ?? attributed
    failedReplies += amount
    unattributedReplies += Math.max(0, amount - attributed)
  }
  return { failedReplies, unattributedReplies }
}

export function totalLabel(data: Pick<ReportData, 'usageByModel'>, amount: string): string {
  const rows = (data.usageByModel ?? []).flatMap((group) => group.models)
  return data.usageByModel?.some((group) => group.partialCost) ||
    rows.some((row) => row.costUsd === null)
    ? `unknown (${amount} known)`
    : amount + (rows.some((row) => row.estimated) ? ' (includes API-equivalent estimates)' : '')
}
