import { ReviewError } from '../finding.mts'
import { parseStartingReview, type StartingReview } from './approval-check-review.mts'
import type { ExpectedFinding } from './cases.mts'

/**
 * The review an approval-check case starts from: one a full review would Approve (no finding
 * above medium, no question), as the verifier left it. `unwanted` lists the findings the check
 * must not add. The case's own `expected` claims are the findings the check must add; a positive
 * case is mined from a head where it did.
 */
export type ApprovalCheckCase = StartingReview & {
  /** The verifier's description of the change, as `approvalCheckInput` is given it. */
  pullRequestSummary: string
  /** The verifier's review summary. */
  summary: string
  /** Claims the check must not raise; an attempt that adds a matching finding fails. */
  unwanted: ExpectedFinding[]
}

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function text(record: Json, field: string, where: string): string {
  const value = record[field]
  if (typeof value !== 'string' || value.trim() === '')
    throw new ReviewError(`${where}: ${field} must be a non-empty string`)
  return value
}

/** Reads a case's `approvalCheck` field; absent for a case no approval-check bench uses. */
export function parseApprovalCheckCase(
  raw: unknown,
  where: string,
  expectedCount: number,
): { approvalCheck?: ApprovalCheckCase } {
  if (raw === undefined) return {}
  const here = `${where}.approvalCheck`
  if (!isRecord(raw)) throw new ReviewError(`${here}: must be an object`)
  const claims = raw.unwanted ?? []
  if (!Array.isArray(claims) || (claims.length === 0 && expectedCount === 0))
    throw new ReviewError(
      `${here}: unwanted must list at least one claim, or the case must expect one`,
    )
  const unwanted = claims.map((entry: unknown, index) => {
    const at = `${here}.unwanted[${index}]`
    if (!isRecord(entry)) throw new ReviewError(`${at}: must be an object`)
    const path = typeof entry.path === 'string' && entry.path !== '' ? entry.path : null
    return {
      pillar: 'rules',
      severity: 'high',
      path,
      lines: null,
      claim: text(entry, 'claim', at),
    } satisfies ExpectedFinding
  })
  return {
    approvalCheck: {
      ...parseStartingReview(raw, here),
      pullRequestSummary: text(raw, 'pullRequestSummary', here),
      summary: text(raw, 'summary', here),
      unwanted,
    },
  }
}
