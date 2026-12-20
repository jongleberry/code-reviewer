import type { ReviewTarget } from '../targets.mts'

const LINT_RULE_SKILL = 'ratchet-code:lint-rule-authoring'

const GUARD_POINT =
  'The change adds a guard against two runs of the same code overlapping. Find every caller of the guarded code and how each is scheduled or enqueued, then look for what already serialises them: a queue ordering or group key with concurrency 1, a fixed job id or dedupe key held while a run is active, a unique constraint, an existing lock. A schedule alone does not serialise them: a run that outlasts its interval overlaps the next. Claim to test: two runs can overlap, so the guard is needed.'

/** The identifiers of the checks that rule skills in `ratchet-stack` declare and that benchmark cases name. */
const PLUGIN_CHECKS: ReadonlyArray<readonly [skill: string, name: string]> = [
  [LINT_RULE_SKILL, 'untraced-name-passes'],
  [LINT_RULE_SKILL, 'undecided-input-passes'],
  [LINT_RULE_SKILL, 'clean-code-newly-reports'],
  [LINT_RULE_SKILL, 'matcher-input-can-occur'],
  ['ratchet-code:static-analysis-checklist', 'gate-scope-has-data'],
  ['ratchet-workflows:change-review', 'restriction-dropped-in-one-pass'],
  ['ratchet-workflows:change-review', 'sibling-keeps-old-shape'],
  ['ratchet-backend:bounded-iteration', 'peers-stand-down'],
  ['ratchet-backend:postgres-locking', 'unneeded-concurrency-guard'],
]

/**
 * Stand-ins for the checks that installed rule skills declare; the text is not the real text,
 * except `unneeded-concurrency-guard`, whose text a test asserts.
 */
export const offeredTargets = (): ReviewTarget[] =>
  PLUGIN_CHECKS.map(([skill, name]) => ({
    name: `${skill}:${name}`,
    when: `A change a check applies to (${name}).`,
    point: name === 'unneeded-concurrency-guard' ? GUARD_POINT : `Stand-in text for ${name}.`,
    source: `${skill} (review-checks/${name}.md)`,
  }))
