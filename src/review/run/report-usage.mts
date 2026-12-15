import type { Usage } from '../benchmark/usage.mts'
import { summarizeModels } from '../benchmark/usage-summary.mts'
import type { EvidenceReport } from './evidence-types.mts'
import type { ReportData, ReportInput } from './report.mts'

function present(usages: ReadonlyArray<Usage | null>): Usage[] {
  return usages.filter((usage): usage is Usage => usage !== null)
}

export function evidenceUsages(evidence: EvidenceReport | undefined): Array<Usage | null> {
  return evidence === undefined
    ? []
    : [evidence.usage, ...evidence.failedAttempts.map((attempt) => attempt.usage)]
}

/** Tokens and cost per model for each step of the review. */
export function byStep(input: ReportInput) {
  const pillars = input.pillars.flatMap((pillar) => [
    pillar.usage,
    ...pillar.failedAttempts.map((attempt) => attempt.usage),
  ])
  return [
    { name: 'selection', models: summarizeModels(present([input.skillSelection.usage])) },
    { name: 'pillars', models: summarizeModels(present(pillars)) },
    { name: 'verifier', models: summarizeModels(present([input.verifier?.output.usage ?? null])) },
    ...(input.followUps === undefined || input.followUps.usage === null
      ? []
      : [{ name: 'follow-ups', models: summarizeModels([input.followUps.usage]) }]),
    ...(input.learnings?.usage == null
      ? []
      : [{ name: 'learnings', models: summarizeModels([input.learnings.usage]) }]),
    ...(input.evidence === undefined
      ? []
      : [{ name: 'evidence', models: summarizeModels(present(evidenceUsages(input.evidence))) }]),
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
  return rows.some((row) => row.costUsd === null)
    ? `unknown (${amount} known)`
    : amount + (rows.some((row) => row.estimated) ? ' (includes API-equivalent estimates)' : '')
}
