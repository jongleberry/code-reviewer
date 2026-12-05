import { ReviewError, SEVERITIES } from '../finding.mts'
import type { Finding, SkippedPillar } from '../finding.mts'
import { PILLARS, type BuiltinPillar } from '../pillar-name.mts'

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const TEXT_FIELDS = ['path', 'fix', 'suggestion', 'prevent'] as const
const LINE_FIELDS = ['line', 'startLine'] as const

function fail(at: string, message: string): never {
  throw new ReviewError(`${at}: ${message}`)
}

function pillarName(value: unknown, at: string): BuiltinPillar {
  return PILLARS.find((name) => name === value) ?? fail(at, 'pillar must be a built-in pillar')
}

function text(record: Json, field: string, at: string): string {
  const value = record[field]
  if (typeof value !== 'string' || value.trim() === '')
    fail(at, `${field} must be a non-empty string`)
  return value
}

/** Reads one finding of the review the check starts from, in the shape a pillar or the verifier gives. */
function parseFinding(raw: unknown, at: string): Finding {
  if (!isRecord(raw)) return fail(at, 'must be an object')
  const severity =
    SEVERITIES.find((name) => name === raw.severity) ?? fail(at, 'severity is not known')
  const finding: Finding = {
    pillar: pillarName(raw.pillar, at),
    severity,
    title: text(raw, 'title', at),
    body: text(raw, 'body', at),
  }
  for (const field of TEXT_FIELDS)
    if (raw[field] !== undefined) finding[field] = text(raw, field, at)
  for (const field of LINE_FIELDS) {
    const value = raw[field]
    if (value === undefined) continue
    if (!Number.isInteger(value) || (value as number) < 1)
      fail(at, `${field} must be a positive integer`)
    finding[field] = value as number
  }
  if (raw.preExisting !== undefined) {
    if (raw.preExisting !== true) fail(at, 'preExisting must be true when set')
    finding.preExisting = true
  }
  if (raw.side !== undefined) {
    if (raw.side !== 'LEFT' && raw.side !== 'RIGHT') fail(at, 'side must be LEFT or RIGHT')
    finding.side = raw.side
  }
  return finding
}

function list(raw: unknown, at: string): unknown[] {
  if (raw === undefined) return []
  return Array.isArray(raw) ? raw : fail(at, 'must be an array')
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

/** Reads `findings`, `dropped`, `ran` and `skipped` of a case's `approvalCheck`; each defaults to a quiet review. */
export function parseStartingReview(raw: Json, here: string): StartingReview {
  return {
    findings: list(raw.findings, `${here}.findings`).map((entry, index) =>
      parseFinding(entry, `${here}.findings[${index}]`),
    ),
    dropped: list(raw.dropped, `${here}.dropped`).map((entry, index) => {
      const at = `${here}.dropped[${index}]`
      if (!isRecord(entry)) return fail(at, 'must be an object')
      return {
        finding: parseFinding(entry.finding, `${at}.finding`),
        reason: text(entry, 'reason', at),
      }
    }),
    ran:
      raw.ran === undefined
        ? [...PILLARS]
        : list(raw.ran, `${here}.ran`).map((name) => pillarName(name, `${here}.ran`)),
    skipped: list(raw.skipped, `${here}.skipped`).map((entry, index) => {
      const at = `${here}.skipped[${index}]`
      if (!isRecord(entry)) return fail(at, 'must be an object')
      return { pillar: pillarName(entry.pillar, at), reason: text(entry, 'reason', at) }
    }),
  }
}
