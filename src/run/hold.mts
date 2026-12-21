import type { FlagAction } from '../review/flag.mts'
import type { HoldRule, RunSettings } from '../review/rules/run-parse.mts'
import { CARRIED_RULES, type Released } from './released.mts'

/** What the hold rules look at; every field is read from the finished run or from GitHub. */
export type HoldFacts = {
  /** Open questions in the review. */
  questions: number
  /** The kind and action of each flag the review raised; only `hold` flags match `flagged`. */
  flags: Array<{ kind: string; action: FlagAction }>
  /** Places the diff or the conversation was cut short. */
  truncated: string[]
  /** Pillars, the evidence run or the verifier that failed or were blocked. */
  partial: string[]
  /** Why a pillar's input was cut or a pillar timed out, and the patches left unread; empty for a complete review. */
  incomplete: string[]
}

/**
 * `post-hold` is `--post hold`, which is a request and not a configurable rule. `incomplete` is
 * built in and not configurable: an incomplete review always waits for the review-loop
 * orchestrator, which reads what was cut off and then posts it.
 */
export type Held = { rule: HoldRule | 'post-hold' | 'incomplete'; why: string }

/** The held rules, and a note for each rule a person's earlier release skipped. */
export type HoldDecision = { held: Held[]; attention: string[]; released: string[] }

export function holdDecision(
  facts: HoldFacts,
  settings: RunSettings,
  released: Released = {},
): HoldDecision {
  const attention: string[] = []
  const flagged = facts.flags.filter((flag) => flag.action === 'hold')
  const checks: Array<[HoldRule, string | undefined]> = [
    [
      'unclear-intent',
      facts.questions > 0 ? `${facts.questions} open question(s) need an answer` : undefined,
    ],
    [
      'flagged',
      flagged.length > 0
        ? `${flagged.length} flag(s): ${[...new Set(flagged.map((flag) => flag.kind))].join(', ')}`
        : undefined,
    ],
    ['cut-short', facts.truncated.length > 0 ? facts.truncated.join('; ') : undefined],
    ['partial-failure', facts.partial.length > 0 ? facts.partial.join('; ') : undefined],
  ]
  const held: Held[] =
    facts.incomplete.length > 0 ? [{ rule: 'incomplete', why: facts.incomplete.join('; ') }] : []
  const skipped: string[] = []
  for (const [rule, why] of checks) {
    if (why === undefined) continue
    const carried = CARRIED_RULES.find((name) => name === rule)
    const release = carried === undefined ? undefined : released[carried]
    if (settings.hold.includes(rule)) {
      if (release === undefined) {
        held.push({ rule, why })
        continue
      }
      skipped.push(`${rule} released at ${release.head.slice(0, 12)}`)
    }
    attention.push(`${rule}: ${why}`)
  }
  return { held, attention, released: skipped }
}
