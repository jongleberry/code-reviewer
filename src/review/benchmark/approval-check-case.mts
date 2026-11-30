import { ReviewError } from '../finding.mts'
import type { ExpectedFinding } from './cases.mts'

/**
 * The review an approval-check case starts from: no findings and no questions, so a full review
 * would Approve, with every pillar run. `unwanted` lists the findings the check must not add.
 */
export type ApprovalCheckCase = {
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
): { approvalCheck?: ApprovalCheckCase } {
  if (raw === undefined) return {}
  const here = `${where}.approvalCheck`
  if (!isRecord(raw)) throw new ReviewError(`${here}: must be an object`)
  if (!Array.isArray(raw.unwanted) || raw.unwanted.length === 0)
    throw new ReviewError(`${here}: unwanted must list at least one claim`)
  const unwanted = raw.unwanted.map((entry: unknown, index) => {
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
      pullRequestSummary: text(raw, 'pullRequestSummary', here),
      summary: text(raw, 'summary', here),
      unwanted,
    },
  }
}
