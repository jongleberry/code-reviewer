import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import type { TrackerIo } from '../tracker/types.mts'
import type { PullTarget } from './target.mts'

/** Added to a parsed reset, so a retry does not land on the second the limit lifts. */
export const PARK_MARGIN_MS = 5 * 60 * 1000
/** How long a request is parked when the reset time is unknown: the normal retry cadence. */
export const PARK_FALLBACK_MS = 60 * 60 * 1000
/** A reset further off than a weekly limit can be is a misread, so it counts as unknown. */
export const PARK_MAX_MS = 8 * 24 * 60 * 60 * 1000

/** What the harness said about the limit: the machine-wide "limited until" record. */
export type UsageLimitRecord = {
  harness: string
  resetText: string | null
  resetsAt: string | null
  /** ISO time before which no review is started. */
  until: string
  /** True when the reset time was unknown and `until` is the fixed interval. */
  fallback: boolean
}

const limitPath = (store: TrackerIo) => join(store.dir, 'usage-limit.json')
const parkedPath = (store: TrackerIo, pull: PullTarget) =>
  join(store.dir, `parked-${pull.repo.toLowerCase().replace('/', '@')}-${pull.pr}.json`)

/** When to try again: the parsed reset plus the margin, or the fixed interval when it is unknown or implausible. */
export function parkUntil(
  resetsAt: string | null | undefined,
  now: Date,
): { until: string; fallback: boolean } {
  const reset = resetsAt == null ? Number.NaN : Date.parse(resetsAt)
  const known = reset > now.getTime() && reset - now.getTime() <= PARK_MAX_MS
  const at = known ? reset + PARK_MARGIN_MS : now.getTime() + PARK_FALLBACK_MS
  return { until: new Date(at).toISOString(), fallback: !known }
}

/** The limit in force now; one that has passed, or is unreadable, is no limit. */
export function activeLimit(store: TrackerIo): UsageLimitRecord | undefined {
  const text = store.read(limitPath(store))
  if (text === undefined || text === '') return undefined
  try {
    const record = JSON.parse(text) as UsageLimitRecord
    return Date.parse(record.until) > store.now().getTime() ? record : undefined
  } catch {
    return undefined
  }
}

/** Records that reviews are limited until `record.until`; a later time already recorded stays. */
export function writeLimit(store: TrackerIo, record: UsageLimitRecord) {
  const kept = activeLimit(store)
  if (kept !== undefined && kept.until > record.until) return
  store.write(limitPath(store), JSON.stringify(record))
}

/** The post mode a parked request keeps; the default (`auto`) is stored as nothing. */
export type ParkedPost = { post?: 'hold' }

/**
 * Parks `pull`: `wait` hands it back as a request once `until` has passed. `post` is the mode the
 * parking run was given; a `hold` already recorded for the pull request stays when this run gave none.
 */
export function parkRequest(
  store: TrackerIo,
  pull: PullTarget,
  until: string,
  post: 'auto' | 'hold' = 'auto',
) {
  const kept = parkedRequests(store).find(
    (parked) => parked.repo.toLowerCase() === pull.repo.toLowerCase() && parked.pr === pull.pr,
  )
  const hold = post === 'hold' || kept?.post === 'hold'
  store.write(
    kept?.path ?? parkedPath(store, pull),
    JSON.stringify({ repo: pull.repo, pr: pull.pr, until, ...(hold ? { post: 'hold' } : {}) }),
  )
}

type Parked = PullTarget & ParkedPost & { until: string; path: string; observed: string }

/** Every parked request; an empty or unreadable file is none. */
export function parkedRequests(store: TrackerIo): Parked[] {
  let names: string[]
  try {
    names = readdirSync(store.dir)
  } catch {
    return []
  }
  const found: Parked[] = []
  for (const name of names.filter((file) => /^parked-.+\.json$/u.test(file))) {
    try {
      const path = join(store.dir, name)
      const observed = store.read(path) || 'null'
      const record = JSON.parse(observed) as Parked | null
      if (record !== null && Number.isFinite(Date.parse(record.until)))
        found.push({ ...record, path, observed })
    } catch {
      // An unreadable record is dropped; the request label still shows the request in `queue`.
    }
  }
  return found
}

/** Leave the record on disk until wait has checked the pull request. */
export function dueParked(
  store: TrackerIo,
  owners: readonly string[],
): Array<PullTarget & ParkedPost & { finish: () => void }> {
  const now = store.now().getTime()
  const mine = new Set(owners.map((owner) => owner.toLowerCase()))
  const due = parkedRequests(store).filter(
    (parked) =>
      Date.parse(parked.until) <= now &&
      mine.has((parked.repo.split('/')[0] as string).toLowerCase()),
  )
  return due.map(({ repo, pr, post, path, observed }) => {
    return {
      repo,
      pr,
      ...(post === undefined ? {} : { post }),
      finish() {
        if (store.read(path) === observed) store.write(path, '')
      },
    }
  })
}
