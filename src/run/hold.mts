import type { FlagAction } from '../review/flag.mts'
import type { HoldRule, RunSettings } from '../review/rules/run-parse.mts'
import { CARRIED_RULES, type CarriedRule, type Released } from './released.mts'

/** What the hold rules look at; every field is read from the finished run or from GitHub. */
export type HoldFacts = {
  /** Open questions in the review. */
  questions: number
  /** The kind and action of each flag the review raised; only `hold` flags hold it. */
  flags: Array<{ kind: string; action: FlagAction }>
  /** Places the diff or the conversation was cut short. */
  truncated: string[]
  /** Pillars, the evidence run or the verifier that failed or were blocked. */
  partial: string[]
  authMode: 'app' | 'gh'
  /** Posted text over three times its target, which a real post refuses. */
  tooLong: string[]
}

/** `post-hold` is `--post hold`, which is a request and not a configurable rule. */
export type Held = { rule: HoldRule | 'post-hold'; why: string }

/** The held rules, and a note for each rule a person's earlier release skipped. */
export type HoldDecision = { held: Held[]; released: string[] }

/**
 * The enabled rules that match, in a fixed order (an empty `held` means the review may be posted),
 * minus the rules a person released on this pull request (`released`, read from this
 * machine's own records). The size of a change holds nothing: whether a large change needs a
 * person is the verifier's call. Only a read that was cut short holds, since then the review did
 * not see the whole change.
 */
export function holdDecision(
  facts: HoldFacts,
  settings: RunSettings,
  released: Released = {},
): HoldDecision {
  const { rules } = settings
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
    [
      'not-app-identity',
      facts.authMode === 'app' ? undefined : 'calls use the local gh login, not the GitHub App',
    ],
    [
      'text-too-long',
      facts.tooLong.length > 0
        ? `posted text is over three times its target: ${facts.tooLong.join('; ')}`
        : undefined,
    ],
  ]
  const held: Held[] = []
  const skipped: string[] = []
  for (const [rule, why] of checks) {
    if (!rules[rule] || why === undefined) continue
    const carried = (CARRIED_RULES as readonly string[]).includes(rule)
    const release = carried ? released[rule as CarriedRule] : undefined
    if (release === undefined) {
      held.push({ rule, why })
      continue
    }
    skipped.push(`${rule} released at ${release.head.slice(0, 12)}`)
  }
  return { held, released: skipped }
}
