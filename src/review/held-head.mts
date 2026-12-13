import type { LabelIo } from './labels.mts'
import type { LabelNames } from './settings.mts'

/** One timeline row: the event name and the one value that matters for it. */
export type TimelineRow = { event: string; value: string }

/**
 * The current hold's head, how many times the timeline shows the held label added, and
 * `pushedAfter`: the newest head the timeline shows once a force-push followed the current hold
 * (the force-push target, or a commit pushed after it). A force-push drops the replaced commits
 * from the timeline, so the held head is then often unknown, but the push itself proves the head
 * moved, and every head after it is newer than the hold.
 */
export type Held = { head: string | undefined; placements: number; pushedAfter?: string }

/**
 * Which head the current hold was placed on, read from the pull request timeline, which GitHub
 * orders by when each thing happened (a push cannot be moved before a label). The head is the
 * newest commit or force-push target before the last `held` label; undefined when the label is
 * not on the timeline last as added, or no head precedes it.
 */

export function heldFrom(rows: readonly TimelineRow[], heldLabel: string): Held {
  let head: string | undefined
  let held: string | undefined
  let placements = 0
  let active = false
  let pushedAfter: string | undefined
  for (const { event, value } of rows) {
    if (event === 'committed' || event === 'head_ref_force_pushed') {
      head = value
      if (active && (event === 'head_ref_force_pushed' || pushedAfter !== undefined)) {
        pushedAfter = value
      }
    } else if (value === heldLabel && event === 'labeled') {
      held = head
      placements += 1
      active = true
      pushedAfter = undefined
    } else if (value === heldLabel && event === 'unlabeled') {
      held = undefined
      active = false
      pushedAfter = undefined
    }
  }
  return {
    head: held?.toLowerCase(),
    placements,
    ...(pushedAfter === undefined ? {} : { pushedAfter: pushedAfter.toLowerCase() }),
  }
}

/** The actor of the newest `labeled` row for `label`, from rows of `label<TAB>actor`; undefined when there is none or its actor is gone. */
export function lastLabeledBy(rows: readonly TimelineRow[], label: string): string | undefined {
  const actor = rows.findLast((row) => row.event === label)?.value
  return actor === '' ? undefined : actor
}

// Decode jq @tsv once, so a literal backslash followed by t stays literal.
const escapes = new Map([
  ['\\\\', '\\'],
  ['\\t', '\t'],
  ['\\n', '\n'],
  ['\\r', '\r'],
])
const unescapeField = (field: string) =>
  field.replace(/\\[\\tnr]/gu, (match) => escapes.get(match) as string)

/** Parses `event<TAB>value` lines, the shape the timeline query prints. */
export function parseTimelineRows(text: string): TimelineRow[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [event = '', value = ''] = line.split('\t')
      return { event: unescapeField(event), value: unescapeField(value.trim()) }
    })
}

/**
 * Whether a hold is out of date: it was placed on a head other than `headSha`, or `headSha` was
 * force-pushed after it, so its review is stale and the new head may be reviewed. Anything unknown
 * (no head given, a failed or empty timeline read) keeps the hold, and the reason says how to
 * release it.
 */
export async function holdStatus(
  io: LabelIo,
  names: LabelNames,
  headSha: string | undefined,
): Promise<{ stale: true; held: Held } | { stale: false; reason: string }> {
  const held =
    headSha === undefined ? undefined : await io.heldHead(names.held).catch(() => undefined)
  const head = headSha?.toLowerCase()
  if (held !== undefined && head !== undefined) {
    if (held.head === head) return { stale: false, reason: 'held for a person' }
    if (held.head !== undefined || held.pushedAfter === head) return { stale: true, held }
  }
  return {
    stale: false,
    reason: `held for a person (the held head could not be determined; remove the ${names.held} label or run claim --force to review again)`,
  }
}
