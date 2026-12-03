import { join } from 'node:path'

import type { ReviewDeps } from '../cli/deps.mts'
import type { RunSettings } from '../review/rules/run-parse.mts'
import type { changeFacts, RunFacts } from './facts.mts'
import { holdDecision, type HoldDecision } from './hold.mts'
import type { RunFlags } from './preflight.mts'
import { HELD_FILE, readReleased, type HeldRecord } from './released.mts'

/** The held rules, or `--post hold`'s own reason, less the rules a person released earlier. */
export function decide(
  deps: ReviewDeps,
  flags: RunFlags,
  facts: RunFacts,
  change: ReturnType<typeof changeFacts>,
  tooLong: string[],
  settings: RunSettings,
): HoldDecision {
  if (flags.post === 'hold') {
    return { held: [{ rule: 'post-hold', why: '--post hold' }], released: [] }
  }
  const released = readReleased(deps.tracker(), flags.pull.repo, flags.pull.pr)
  const hold = { ...facts, ...change, tooLong, authMode: deps.authMode() }
  return holdDecision(hold, settings, released)
}

/**
 * Writes what a held run held for, so a later `post` of it counts as a release of those rules. It
 * keeps the `reviewId` of the review the hold was decided on (from the facts read for the decision,
 * not read again), so `post` releases only when the posted review is that one.
 */
export function recordHeld(
  deps: ReviewDeps,
  out: string,
  held: HoldDecision['held'],
  change: Pick<HeldRecord, 'files' | 'lines'>,
  reviewId: string | null,
): void {
  const { files, lines } = change
  const record: HeldRecord = {
    rules: held.map(({ rule }) => rule),
    files,
    lines,
    ...(reviewId === null ? {} : { reviewId }),
  }
  deps.tracker().write(join(out, HELD_FILE), JSON.stringify(record))
}
