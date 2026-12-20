import { resolve } from 'node:path'

import type { TrackerIo } from '../tracker/types.mts'
import { checkedKey, saveChecked } from './checked.mts'
import { collectOutcomes, DEFAULT_SINCE_DAYS, MAX_PULLS } from './collect.mts'
import { writeDigest } from './digest.mts'
import { settleBranchNotes } from './promote-learnings.mts'
import { SWEEP_TOKEN_ENV, runningFile, withLock } from './lock.mts'
import { saveOutcomes } from './store.mts'
import { OUTCOMES, type OutcomesIo } from './types.mts'

export type OutcomesValues = {
  repo?: string[] | undefined
  owner?: string | undefined
  pr?: string | undefined
  since?: string | undefined
  day?: string | undefined
  out?: string | undefined
}

const positive = (flag: string, value: string | undefined, fallback: number | undefined) => {
  if (value === undefined) return fallback
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1)
    throw new Error(`--${flag} must be a positive integer.`)
  return number
}

/**
 * `code-reviewer outcomes`: reads GitHub (it never writes to it), stores one row per finding, and settles the branch notes of a finished pull request.
 * Returns the JSON summary and the lines for stderr.
 */
export async function outcomesCommand(
  values: OutcomesValues,
  tracker: TrackerIo,
  io: OutcomesIo,
): Promise<{ summary: object; messages: string[] }> {
  const repos = values.repo ?? []
  if (repos.length === 0 && values.owner === undefined) {
    throw new Error('outcomes needs --repo or --owner.')
  }
  const { rows, pulls, notChecked, behind, settled, ended, checked, unread, problems, warnings } =
    await collectOutcomes(
      {
        repos,
        owner: values.owner,
        pr: positive('pr', values.pr, undefined),
        sinceDays: positive('since', values.since, DEFAULT_SINCE_DAYS) as number,
      },
      tracker,
      io,
    )
  const stored = saveOutcomes(tracker, rows)
  const promotion = await settleBranchNotes(ended, io)
  // A pull request whose notes were not settled is read again next sweep, as an unread one is.
  for (const label of promotion.failed) {
    const [repo = '', pr = ''] = label.split('#')
    const key = checkedKey(repo, Number(pr))
    checked.set(key, { ...checked.get(key), at: tracker.now().toISOString(), state: 'UNREAD' })
  }
  saveChecked(tracker, checked)
  const byOutcome = Object.fromEntries(
    OUTCOMES.map((outcome) => [outcome, rows.filter((row) => row.outcome === outcome).length]),
  )
  const messages = [...problems, ...promotion.problems]
  if (notChecked > 0) {
    messages.push(`${notChecked} more pull requests not checked (at most ${MAX_PULLS} per run).`)
  }
  return {
    summary: {
      pulls,
      findings: rows.length,
      stored: stored.length,
      notChecked,
      behind,
      settled,
      unread,
      // The problems stderr shows, less those `unread` names, for a sweep that reads only this line.
      warnings: [...warnings, ...promotion.problems],
      byOutcome,
      promoted: promotion.promoted,
      archived: promotion.archived,
    },
    messages,
  }
}

/** `code-reviewer outcomes digest`: writes the Markdown digest and returns its path. */
export function digestCommand(values: OutcomesValues, tracker: TrackerIo): { path: string } {
  const day = values.day ?? tracker.now().toISOString().slice(0, 10)
  const out = values.out === undefined ? undefined : resolve(values.out)
  return { path: writeDigest(tracker, day, out) }
}

/**
 * `outcomesCommand` while holding the sweep's running marker, so it never rewrites the store at the
 * same time as a sweep or another run. It throws before any work when one is running, and releases the
 * marker when it ends. Run by a sweep, it inherits the sweep's marker through `SWEEP_TOKEN_ENV`.
 */
export const lockedOutcomes = (
  values: OutcomesValues,
  tracker: TrackerIo,
  io: OutcomesIo,
  env: Record<string, string | undefined> = process.env,
) =>
  withLock(runningFile(tracker.dir), tracker.now(), env[SWEEP_TOKEN_ENV], () =>
    outcomesCommand(values, tracker, io),
  )
