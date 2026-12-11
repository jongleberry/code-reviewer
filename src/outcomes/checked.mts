import { join } from 'node:path'

import { asRecord } from '../tracker/json.mts'
import type { TrackerIo } from '../tracker/types.mts'

/** Beside `outcomes.jsonl`: when each pull request was last read, and its state then. */
export const CHECKED_FILE = 'outcomes-checked.json'

/**
 * One pull request's last read: when, its state then (`OPEN`, `MERGED` or `CLOSED`, or `UNREAD` when
 * the read failed), and the oldest posted review it covered (`from`).
 */
export type Checked = { at: string; state: string; from?: string }

/** Keyed `owner/repo#N`, lowercase. */
export type CheckedMap = Map<string, Checked>

export const checkedKey = (repo: string, pr: number) => `${repo.toLowerCase()}#${pr}`

/** The stored reads; a missing or unreadable file, or an entry that is not one, reads as none. */
export function readChecked(io: TrackerIo): CheckedMap {
  try {
    const record = asRecord(JSON.parse(io.read(join(io.dir, CHECKED_FILE)) ?? '{}'))
    return new Map(
      Object.entries(record).flatMap(([key, value]) => {
        const entry = asRecord(value)
        if (typeof entry.at !== 'string' || typeof entry.state !== 'string') return []
        const from = typeof entry.from === 'string' ? { from: entry.from } : {}
        return [[key, { at: entry.at, state: entry.state, ...from }] as const]
      }),
    )
  } catch {
    return new Map()
  }
}

/** Merges `updates` into the stored reads. */
export function saveChecked(io: TrackerIo, updates: CheckedMap): void {
  if (updates.size === 0) return
  const merged = new Map([...readChecked(io), ...updates])
  io.write(join(io.dir, CHECKED_FILE), `${JSON.stringify(Object.fromEntries(merged), null, 2)}\n`)
}

const FINAL = new Set(['MERGED', 'CLOSED'])

/**
 * Settled: the last read found the pull request merged or closed, after its newest posted review,
 * and covered its oldest one (a wider `--since` reaches reviews an earlier read left out). Its
 * outcomes were final then, so reading it again finds nothing new.
 */
export function settled(
  last: Checked | undefined,
  posts: { oldest: string; newest: string },
): boolean {
  return (
    last !== undefined &&
    FINAL.has(last.state) &&
    last.at >= posts.newest &&
    last.from !== undefined &&
    last.from <= posts.oldest
  )
}

/**
 * The order to read pull requests in: never read first, then the longest since its last read, then
 * the newest activity. A run capped short of the whole list starts the next one where this one stopped.
 */
export function readOrder<T>(
  groups: readonly T[],
  last: (group: T) => Checked | undefined,
  newest: (group: T) => string,
): T[] {
  return [...groups].sort((a, b) => {
    const at = (group: T) => last(group)?.at ?? ''
    return at(a).localeCompare(at(b)) || newest(b).localeCompare(newest(a))
  })
}
