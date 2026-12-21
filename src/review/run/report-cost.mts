import type { Usage } from '../benchmark/usage.mts'
import { evidenceUsages, failedReplyCosts } from './report-usage.mts'
import type { ReportData } from './report.mts'

const spent = (usage: Usage | null): number => usage?.costUsd ?? 0

/** Review spending, including failed attempts. Completed reply assessments report their costs separately. */
export function costBreakdown(data: ReportData) {
  const pillars = data.pillars.reduce(
    (sum, pillar) =>
      sum +
      spent(pillar.usage) +
      pillar.failedAttempts.reduce((inner, attempt) => inner + spent(attempt.usage), 0),
    0,
  )
  const selection = spent(data.skillSelection.usage)
  const verifier = spent(data.verifier?.usage ?? null)
  const evidence = evidenceUsages(data.evidence).reduce((sum, usage) => sum + spent(usage), 0)
  const followUps = spent(data.followUps?.usage ?? null)
  const learnings = spent(data.learnings?.usage ?? null)
  const replies = failedReplyCosts(data.usageByModel)
  const total =
    selection + pillars + verifier + evidence + followUps + learnings + replies.failedReplies
  return { selection, pillars, verifier, evidence, followUps, learnings, ...replies, total }
}
