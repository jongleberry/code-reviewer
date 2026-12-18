import { ReviewError } from '../finding.mts'
import type { PriorFinding } from '../context.mts'
import type { PreviousReview } from '../context/types.mts'
import type { PushKind } from '../push-types.mts'
import type { HeldEvidence } from '../run/evidence-reuse.mts'
import { asFinding } from '../run/body-carry.mts'
import { DROPPED_SCHEMA } from '../run/verify-dropped.mts'

/** An earlier finding still open as a thread, labeled with what the since-diff does to it. */
export type FollowUpThread = PriorFinding & { threadId: string; expect: 'fixed' | 'open' }

/**
 * A follow-up case: this machine's earlier review, the findings still open as threads (each labeled
 * with whether the since-diff fixes it), and the earlier review's evidence that still applies. The
 * fixture directory holds a `reviewed/` tree, the code the earlier review saw; it is diffed against
 * `head/` to make the since-diff.
 */
export type FollowUpCase = {
  previous: PreviousReview
  unresolved: FollowUpThread[]
  /** Earlier findings posted in a review body, with no thread; the verifier gets them as input findings. */
  bodyFindings?: FollowUpBody[]
  held?: HeldEvidence[]
  /**
   * Set when `bodyFindings` are the findings of a review that was never posted, carried forward by
   * `prepare` over a push of this kind (null when it could not be classified). Without `sha`, that
   * is the pull request's only earlier review (`previous`), with no threads or since-diff. With
   * `sha`, it is a later review at that head, beside the posted `previous` whose threads and
   * since-diff the follow-up keeps.
   */
  unposted?: { push: PushKind | null; sha?: string }
  /** History was rewritten since `previous.sha`: `reviewed/` holds the earlier own diff on the new base, so `since/` is only the own change. */
  rewritten?: true
}

/** An earlier finding with no thread, labeled with whether the since-diff fixes it. */
export type FollowUpBody = PriorFinding & { threadId: null; body: string; expect: 'fixed' | 'open' }

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function fail(where: string, message: string): never {
  throw new ReviewError(`${where}: ${message}`)
}

function text(record: Json, field: string, where: string): string {
  const value = record[field]
  if (typeof value !== 'string' || value === '') fail(where, `${field} must be a non-empty string`)
  return value
}

function textOrNull(record: Json, field: string, where: string): string | null {
  const value = record[field]
  return value === undefined || value === null ? null : text(record, field, where)
}

function lineOrNull(record: Json, where: string): number | null {
  const value = record.line
  if (value === undefined || value === null) return null
  if (!Number.isInteger(value) || (value as number) < 1)
    fail(where, 'line must be a positive integer')
  return value as number
}

function previousOf(raw: unknown, where: string): PreviousReview {
  if (!isRecord(raw)) return fail(where, 'previous must be an object')
  if (!Array.isArray(raw.findings)) fail(where, 'previous.findings must be an array')
  const findings = raw.findings.map((entry: unknown, at) => {
    const here = `${where}.previous.findings[${at}]`
    if (!isRecord(entry)) return fail(here, 'must be an object')
    return {
      severity: textOrNull(entry, 'severity', here),
      title: textOrNull(entry, 'title', here),
      pillar: textOrNull(entry, 'pillar', here),
      path: textOrNull(entry, 'path', here),
      line: lineOrNull(entry, here),
    }
  })
  return {
    sha: text(raw, 'sha', `${where}.previous`),
    date: textOrNull(raw, 'date', `${where}.previous`),
    mode: textOrNull(raw, 'mode', `${where}.previous`),
    verdict: textOrNull(raw, 'verdict', `${where}.previous`),
    posted: raw.posted === true,
    reviewUrl: textOrNull(raw, 'reviewUrl', `${where}.previous`),
    findings,
  }
}

function threadOf(raw: unknown, where: string): FollowUpThread {
  if (!isRecord(raw)) return fail(where, 'must be an object')
  if (raw.expect !== 'fixed' && raw.expect !== 'open') fail(where, 'expect must be fixed or open')
  return {
    threadId: text(raw, 'threadId', where),
    severity: text(raw, 'severity', where),
    pillar: text(raw, 'pillar', where),
    title: text(raw, 'title', where),
    path: textOrNull(raw, 'path', where),
    line: lineOrNull(raw, where),
    outdated: raw.outdated === true,
    expect: raw.expect,
  }
}

function bodyOf(raw: unknown, where: string): FollowUpBody {
  if (!isRecord(raw)) return fail(where, 'must be an object')
  if (raw.expect !== 'fixed' && raw.expect !== 'open') fail(where, 'expect must be fixed or open')
  const entry: FollowUpBody = {
    threadId: null,
    severity: text(raw, 'severity', where),
    pillar: text(raw, 'pillar', where),
    title: text(raw, 'title', where),
    path: textOrNull(raw, 'path', where),
    line: lineOrNull(raw, where),
    outdated: false,
    body: text(raw, 'body', where),
    expect: raw.expect,
  }
  if (asFinding(entry) === undefined) fail(where, 'severity or pillar is not one the reviewer has')
  return entry
}

function heldOf(raw: unknown, where: string): HeldEvidence[] {
  if (!Array.isArray(raw)) return fail(where, 'held must be an array')
  return raw.map((entry: unknown, at) => {
    const here = `${where}.held[${at}]`
    if (!isRecord(entry)) return fail(here, 'must be an object')
    return {
      source: text(entry, 'source', here),
      commit: text(entry, 'commit', here),
      status: text(entry, 'status', here),
      result: text(entry, 'result', here),
    }
  })
}

const PUSH_KINDS: readonly string[] = ['base-merges-only', 'rebase-same-change', 'substantive']

function unpostedOf(raw: unknown, where: string): FollowUpCase['unposted'] {
  if (raw === undefined) return undefined
  const push = isRecord(raw) ? raw.push : undefined
  if (push !== null && (typeof push !== 'string' || !PUSH_KINDS.includes(push)))
    return fail(where, `unposted.push must be null or one of ${PUSH_KINDS.join(', ')}`)
  const sha =
    isRecord(raw) && raw.sha !== undefined ? text(raw, 'sha', `${where}.unposted`) : undefined
  return { push: push as PushKind | null, ...(sha === undefined ? {} : { sha }) }
}

/** Parses a case's `followUp` into the field to spread into the case; nothing when absent. */
export function parseFollowUp(raw: unknown, where: string): { followUp?: FollowUpCase } {
  if (raw === undefined) return {}
  if (!isRecord(raw)) return fail(where, 'followUp must be an object')
  const here = `${where}.followUp`
  const threads = raw.unresolved === undefined ? [] : raw.unresolved
  const bodies = raw.bodyFindings === undefined ? [] : raw.bodyFindings
  if (!Array.isArray(threads) || !Array.isArray(bodies))
    fail(here, 'unresolved and bodyFindings must be arrays')
  if (threads.length + bodies.length === 0)
    fail(here, 'unresolved or bodyFindings must list at least one earlier finding')
  const unresolved = threads.map((entry: unknown, at) =>
    threadOf(entry, `${here}.unresolved[${at}]`),
  )
  const ids = unresolved.map((entry) => entry.threadId)
  if (new Set(ids).size !== ids.length) fail(here, 'unresolved threadIds must be unique')
  const bodyFindings = bodies.map((entry: unknown, at) =>
    bodyOf(entry, `${here}.bodyFindings[${at}]`),
  )
  const unposted = unpostedOf(raw.unposted, here)
  if (raw.rewritten !== undefined && typeof raw.rewritten !== 'boolean')
    fail(here, 'rewritten must be a boolean')
  if (unposted !== undefined && bodyFindings.length === 0)
    fail(here, 'an unposted review has bodyFindings')
  if (unposted !== undefined && unposted.sha === undefined && unresolved.length > 0)
    fail(here, 'an unposted review with no sha has no unresolved threads')
  return {
    followUp: {
      previous: previousOf(raw.previous, here),
      unresolved,
      ...(bodyFindings.length === 0 ? {} : { bodyFindings }),
      ...(raw.held === undefined ? {} : { held: heldOf(raw.held, here) }),
      ...(unposted === undefined ? {} : { unposted }),
      ...(raw.rewritten === true ? { rewritten: true as const } : {}),
    },
  }
}

type WithProperties = { properties: object }

/** The schema with `fixedThreadIds`, as the live verifier schema has it; unchanged without a follow-up. */
export function withFixedThreads<S extends WithProperties>(
  schema: S,
  followUp: FollowUpCase | undefined,
): S {
  if (followUp === undefined) return schema
  const fixedThreadIds = { type: 'array', items: { type: 'string' } }
  const dropped = followUp.bodyFindings === undefined ? {} : { dropped: DROPPED_SCHEMA }
  return { ...schema, properties: { ...schema.properties, fixedThreadIds, ...dropped } }
}
