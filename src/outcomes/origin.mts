import { join } from 'node:path'

import { readJson } from '../tracker/json.mts'
import type { TrackerIo } from '../tracker/types.mts'
import type { OutcomeRow } from './types.mts'

/** The step that produced a posted finding: a pillar, or the verifier on its own. */
export type Origin = 'pillar' | 'verifier'

/** A run's verifier findings by path and title; `null` where two findings share both and disagree. */
export type Origins = ReadonlyMap<string, Origin | null>

const keyOf = (path: string | null, title: string) => `${path ?? ''}\n${title}`

/**
 * The origin of each finding in a run's `verifier.json`: one that confirms no input finding
 * (`sources: []`) is the verifier's own, any other a pillar's. A run with no run directory, or
 * whose file is missing or malformed, has none. The evidence step and posting keep a finding's
 * path and title, so they join a posted finding back to its verifier finding.
 */
export function readOrigins(read: TrackerIo['read'], runDir: string | null): Origins {
  const origins = new Map<string, Origin | null>()
  if (runDir === null) return origins
  const { findings, sources } = readJson(read, join(runDir, 'verifier.json'))
  if (!Array.isArray(findings) || !Array.isArray(sources)) return origins
  findings.forEach((finding: unknown, index) => {
    const { path, title } = (finding ?? {}) as { path?: unknown; title?: unknown }
    const list: unknown = sources[index]
    if (typeof title !== 'string' || !Array.isArray(list)) return
    const key = keyOf(typeof path === 'string' ? path : null, title)
    const origin: Origin = list.length === 0 ? 'verifier' : 'pillar'
    origins.set(key, origins.has(key) && origins.get(key) !== origin ? null : origin)
  })
  return origins
}

/** The row's origin, or `null` when no single verifier finding has its path and title. */
export const originOf = (origins: Origins, row: Pick<OutcomeRow, 'path' | 'title'>) =>
  origins.get(keyOf(row.path, row.title)) ?? null
