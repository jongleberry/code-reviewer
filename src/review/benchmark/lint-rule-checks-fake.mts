import { builtInTargets, type ReviewTarget } from '../targets.mts'

const SKILL = 'ratchet-code:lint-rule-authoring'

/** Stand-ins for the four lint-rule checks the `ratchet-code` plugin declares; the text is not the real text. */
export const LINT_RULE_CHECKS: ReviewTarget[] = [
  'untraced-name-passes',
  'undecided-input-passes',
  'clean-code-newly-reports',
  'matcher-input-can-occur',
].map((name) => ({
  name: `${SKILL}:${name}`,
  when: `A change to a lint rule (${name}).`,
  point: `Stand-in text for ${name}.`,
  source: `${SKILL} (review-checks/${name}.md)`,
}))

/** The built-in checks plus the stand-ins: what a benchmark offers on a machine with the plugin installed. */
export const offeredTargets = (): ReviewTarget[] => [...builtInTargets(), ...LINT_RULE_CHECKS]
