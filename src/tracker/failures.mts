import { join } from 'node:path'

import { HARNESS_FAILURE_KINDS, type HarnessFailureKind } from '../harness/failure-kind.mts'
import { asRecord, asString, readJson } from './json.mts'
import type { TrackerIo } from './types.mts'

/** Beside a review's `report.json`; see `saveFailedSteps`. */
export const FAILED_STEPS_FILE = 'failed-steps.json'

/** Beside the tracker's `reviews.jsonl` in the state directory. */
export const FAILURES_FILE = 'harness-failures.jsonl'

/**
 * One harness failure or recovered hang. `run` is the review it belongs to and stays on this
 * machine; it only keeps a review that is recorded twice from counting twice.
 */
export type HarnessFailureRow = {
  at: string
  harness: string
  step: string
  kind: HarnessFailureKind | 'killed_after_result'
  run: string
  /** Present only when the first candidate failed and the step moved on. */
  fallbackFrom?: string
}

const kindOf = (value: unknown) => HARNESS_FAILURE_KINDS.find((kind) => kind === value)

function parseRow(value: unknown): HarnessFailureRow | undefined {
  const record = asRecord(value)
  const kind = record.kind === 'killed_after_result' ? record.kind : kindOf(record.kind)
  const at = asString(record.at)
  const harness = asString(record.harness)
  const step = asString(record.step)
  const run = asString(record.run)
  if (kind === undefined || at === null || harness === null || step === null || run === null) {
    return undefined
  }
  const fallbackFrom = asString(record.fallbackFrom)
  return Number.isNaN(Date.parse(at))
    ? undefined
    : { at, harness, step, kind, run, ...(fallbackFrom === null ? {} : { fallbackFrom }) }
}

/** Every recorded failure or recovered hang; a line that is not one is skipped. */
export function readFailures(io: TrackerIo): HarnessFailureRow[] {
  const text = io.read(join(io.dir, FAILURES_FILE)) ?? ''
  return text.split('\n').flatMap((line) => {
    try {
      const row = parseRow(JSON.parse(line))
      return row === undefined ? [] : [row]
    } catch {
      return []
    }
  })
}

/** The steps a review that stopped before its report saved as failed; none when it saved none. */
function savedSteps(read: (path: string) => string | undefined, out: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(read(join(out, FAILED_STEPS_FILE)) ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// Selection is already saved before later steps can stop the review.
export function readFailedSteps(
  read: (path: string) => string | undefined,
  out: string,
): unknown[] {
  const rows = savedSteps(read, out)
  if (rows.some((row) => asRecord(row).step === 'selection')) return rows
  const { skipped } = asRecord(readJson(read, join(out, 'skills.json')).ran)
  const selection = { step: 'selection', skipped }
  if (firstFallback(selection).length) rows.unshift(selection)
  return rows
}

export function firstFallback(entry: unknown) {
  const { step, skipped } = asRecord(entry)
  if (!Array.isArray(skipped)) return []
  const first = asRecord(skipped[0])
  if (first.optedOut === true) return []
  const harness = asString(first.harness)
  const fallbackFrom = asString(first.model)
  const failed = skipped
    .map(asRecord)
    .find(
      (candidate) =>
        candidate.harness === harness &&
        candidate.model === fallbackFrom &&
        candidate.failure !== undefined,
    )
  const kind = kindOf(failed?.failure)
  if (typeof step !== 'string' || harness === null || fallbackFrom === null || kind === undefined)
    return []
  return [{ step, harness, fallbackFrom, kind }]
}

/**
 * Appends a row for each step of a review's `report.json` `ran` list that carries a harness
 * failure or recovered hang, unless this review already recorded that step. No model reads anything.
 */
export function recordFailures(io: TrackerIo, run: string, ran: unknown): void {
  const identity = (row: HarnessFailureRow) =>
    JSON.stringify([row.step, row.fallbackFrom, row.kind === 'killed_after_result'])
  const known = new Set(
    readFailures(io)
      .filter((row) => row.run === run)
      .map(identity),
  )
  const rows = (Array.isArray(ran) ? ran : []).flatMap((entry: unknown) => {
    const record = asRecord(entry)
    const harness = asString(record.harness)
    const step = asString(record.step)
    const kind = record.killedAfterResult === true ? 'killed_after_result' : kindOf(record.failure)
    const at = io.now().toISOString()
    const events: HarnessFailureRow[] = firstFallback(record).map((failure) => ({
      ...failure,
      at,
      run,
    }))
    if (harness !== null && step !== null && kind !== undefined)
      events.push({ at, harness, step, kind, run })
    return events.filter((event) => {
      const key = identity(event)
      if (known.has(key)) return false
      known.add(key)
      return true
    })
  })
  if (rows.length === 0) return
  io.append(join(io.dir, FAILURES_FILE), rows.map((row) => `${JSON.stringify(row)}\n`).join(''))
}
