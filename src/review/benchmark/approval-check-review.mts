import { isRecord, list, parseFinding, parseSkipped, text } from '../finding.mts'
import type { Finding, SkippedPillar } from '../finding.mts'
import { ReviewError } from '../finding.mts'
import { PILLARS, type BuiltinPillar } from '../pillar-name.mts'

function pillarName(value: unknown, where: string): BuiltinPillar {
  const found = PILLARS.find((name) => name === value)
  if (found === undefined) throw new ReviewError(`${where}: pillar must be a built-in pillar`)
  return found
}

/** What the check is shown beyond the two summaries. */
export type StartingReview = {
  /** The findings the verifier kept; the review would still Approve with them (nothing above medium). */
  findings: Finding[]
  /** Pillar findings the verifier dropped, with its reason. */
  dropped: Array<{ finding: Finding; reason: string }>
  /** The pillars that returned an answer; every built-in pillar when the case does not say. */
  ran: BuiltinPillar[]
  skipped: SkippedPillar[]
}

/**
 * Reads `findings`, `dropped`, `ran` and `skipped` of a case's `approvalCheck`, with the parsers a
 * live review's findings go through; each defaults to a quiet review.
 */
export function parseStartingReview(raw: Record<string, unknown>, here: string): StartingReview {
  // `list` reads a null as an empty list; a case that says null for one of these is malformed.
  for (const field of ['findings', 'dropped', 'ran', 'skipped'])
    if (raw[field] === null) throw new ReviewError(`${here}.${field} must be an array.`)
  return {
    findings: list(raw, 'findings').map((entry, index) =>
      parseFinding(entry, `${here}.findings[${index}]`),
    ),
    dropped: list(raw, 'dropped').map((entry, index) => {
      const where = `${here}.dropped[${index}]`
      if (!isRecord(entry)) throw new ReviewError(`${where} must be an object.`)
      return {
        finding: parseFinding(entry.finding, `${where}.finding`),
        reason: text(entry, 'reason', where),
      }
    }),
    ran:
      raw.ran === undefined
        ? [...PILLARS]
        : list(raw, 'ran').map((name) => pillarName(name, `${here}.ran`)),
    skipped: list(raw, 'skipped').map(parseSkipped),
  }
}
