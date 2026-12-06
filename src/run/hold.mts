import type { FlagAction } from '../review/flag.mts'
import type { HoldRule, RunSettings } from '../review/rules/run-parse.mts'
import { CARRIED_RULES, type CarriedRule, type Released } from './released.mts'

/** What the hold rules look at; every field is read from the finished run or from GitHub. */
export type HoldFacts = {
  /** Open questions in the review. */
  questions: number
  /** The kind and action of each flag the review raised; only `hold` flags hold it. */
  flags: Array<{ kind: string; action: FlagAction }>
  files: number
  /** Changed lines outside generated files. */
  lines: number
  /** Places the diff or the conversation was cut short. */
  truncated: string[]
  /** Changed paths a human should read the review for; see `riskyPaths`. */
  riskyPaths: string[]
  /** Pillars, the evidence run or the verifier that failed or were blocked. */
  partial: string[]
  authMode: 'app' | 'gh'
  /** Posted text over three times its target, which a real post refuses. */
  tooLong: string[]
}

/** `post-hold` is `--post hold`, which is a request and not a configurable rule. */
export type Held = { rule: HoldRule | 'post-hold'; why: string }

function listPaths(paths: readonly string[]): string {
  const more = paths.length - 5
  return `${paths.slice(0, 5).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
}

/** The held rules, and a note for each rule a person's earlier release skipped. */
export type HoldDecision = { held: Held[]; released: string[] }

/** Whether the change grew past `regrowth` times the files or lines of the released run. */
function grewPast(facts: HoldFacts, size: { files: number; lines: number }, regrowth: number) {
  return facts.files > size.files * regrowth || facts.lines > size.lines * regrowth
}

/**
 * The enabled rules that match, in a fixed order (an empty `held` means the review may be posted),
 * minus the rules a person released on this pull request (`released`, read from this
 * machine's own records). A released `large-change` holds again only past `regrowth` times the
 * released size; a cut-short diff counts as no size, so a released one stays released.
 */
export function holdDecision(
  facts: HoldFacts,
  settings: RunSettings,
  released: Released = {},
): HoldDecision {
  const { rules, largeChange } = settings
  const overLimit = facts.files > largeChange.files || facts.lines > largeChange.lines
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
    [
      'large-change',
      overLimit
        ? `${facts.files} changed files and ${facts.lines} changed lines, over ${largeChange.files} files or ${largeChange.lines} lines`
        : facts.truncated.length > 0
          ? `cut short: ${facts.truncated.join('; ')}`
          : undefined,
    ],
    [
      'risky-change',
      facts.riskyPaths.length > 0 ? `touches ${listPaths(facts.riskyPaths)}` : undefined,
    ],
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
    const at = release.head.slice(0, 12)
    if (rule !== 'large-change') {
      skipped.push(`${rule} released at ${at}`)
    } else if (overLimit && grewPast(facts, release, largeChange.regrowth)) {
      held.push({
        rule,
        why: `${why}; grew past ${largeChange.regrowth}x the ${release.files} files or ${release.lines} lines released at ${at}`,
      })
    } else {
      skipped.push(
        `large-change released at ${at} (${release.files} files, ${release.lines} lines); now ${facts.files} files, ${facts.lines} lines, within ${largeChange.regrowth}x`,
      )
    }
  }
  return { held, released: skipped }
}
