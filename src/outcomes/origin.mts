import { join } from 'node:path'

import type { Finding } from '../review/finding.mts'
import { locationText } from '../review/render.mts'
import { readJson } from '../tracker/json.mts'
import type { TrackerIo } from '../tracker/types.mts'
import type { OutcomeRow } from './types.mts'

/** The step that produced a posted finding: a pillar, or the verifier on its own. */
export type Origin = 'pillar' | 'verifier'

/** A run's verifier findings by title; `null` where two findings share one and disagree. */
export type Origins = ReadonlyMap<string, Origin | null>

/** A body finding's summary loses its backticks when posted (`renderBodyFinding`). */
const normal = (title: string) => title.replace(/`/gu, '').trim()

/**
 * The titles a posted finding may read back as: its own, and, for a body finding whose location
 * `parseBodyFindings` cannot split off (a path with no dot or slash), the title with that location.
 */
function titlesOf(finding: { title: string; path?: unknown; line?: unknown; startLine?: unknown }) {
  const where = typeof finding.path === 'string' ? locationText(finding as Finding) : ''
  return where === '' ? [finding.title] : [finding.title, `${finding.title} (${where})`]
}

/**
 * The origin of each finding in a run's `verifier.json`: one that confirms no input finding
 * (`sources: []`) is the verifier's own, any other a pillar's. A run with no run directory, or
 * whose file is missing or malformed, has none. It is keyed by title alone, as posting reads it
 * back: placement can move a comment to a renamed path or another line.
 */
export function readOrigins(read: TrackerIo['read'], runDir: string | null): Origins {
  const origins = new Map<string, Origin | null>()
  if (runDir === null) return origins
  const { findings, sources } = readJson(read, join(runDir, 'verifier.json'))
  if (!Array.isArray(findings) || !Array.isArray(sources)) return origins
  findings.forEach((finding: unknown, index) => {
    const entry = (finding ?? {}) as { title?: unknown }
    const list: unknown = sources[index]
    if (typeof entry.title !== 'string' || !Array.isArray(list)) return
    const origin: Origin = list.length === 0 ? 'verifier' : 'pillar'
    for (const title of titlesOf(entry as { title: string })) {
      const key = normal(title)
      origins.set(key, origins.has(key) && origins.get(key) !== origin ? null : origin)
    }
  })
  return origins
}

/** The row's origin, or `null` when no single verifier finding has its title. */
export const originOf = (origins: Origins, row: Pick<OutcomeRow, 'title'>) =>
  origins.get(normal(row.title)) ?? null

/**
 * The targeted check behind each finding of a run's `verifier.json` (its `checks`, aligned with
 * `findings`), keyed by title as `readOrigins` is; `null` where two findings share a title and
 * disagree. A run with no run directory, no file or no `checks` has none.
 */
export function readChecks(
  read: TrackerIo['read'],
  runDir: string | null,
): ReadonlyMap<string, string | null> {
  const checks = new Map<string, string | null>()
  if (runDir === null) return checks
  const { findings, checks: list } = readJson(read, join(runDir, 'verifier.json'))
  if (!Array.isArray(findings) || !Array.isArray(list)) return checks
  findings.forEach((finding: unknown, index) => {
    const entry = (finding ?? {}) as { title?: unknown }
    const check: unknown = list[index]
    if (typeof entry.title !== 'string') return
    const value = typeof check === 'string' ? check : null
    for (const title of titlesOf(entry as { title: string })) {
      const key = normal(title)
      checks.set(key, checks.has(key) && checks.get(key) !== value ? null : value)
    }
  })
  return checks
}

/** The row's targeted check, or `null` when its finding came from none or no single one matches. */
export const checkOf = (
  checks: ReadonlyMap<string, string | null>,
  row: Pick<OutcomeRow, 'title'>,
) => checks.get(normal(row.title)) ?? null
