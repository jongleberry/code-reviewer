import { join } from 'node:path'

import type { Finding } from '../finding.mts'
import type { Question } from '../question.mts'
import { costBreakdown } from './report-cost.mts'
import type { ReportData } from './report.mts'
import { countFindings } from './review-support.mts'

/** The summary line a finished review prints. */
export function reviewSummary(input: {
  data: ReportData
  verified: readonly Finding[]
  questions: readonly Question[]
  report: string
  out: string
  headSha: string
}) {
  const { data } = input
  return {
    claimed: true,
    mode: data.mode,
    verdict: data.verdict,
    findings: countFindings(input.verified),
    questions: input.questions.length,
    costUsd: costBreakdown(data).total,
    report: input.report,
    review: join(input.out, 'review.json'),
    headSha: input.headSha,
    fixedThreadIds: data.fixedThreadIds,
  }
}
