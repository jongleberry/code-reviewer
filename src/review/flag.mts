/** The concerns only a person can settle, with the one-line definition the verifier prompt gives each. */
export const FLAG_DEFINITIONS = {
  architecture: 'a large architectural change made without discussion',
  'acceptance-criteria':
    'the acceptance criteria are questionable, or the change does not follow them',
  'feature-sense': 'the feature does not make sense',
  'wrong-intent': 'the change does not do what was meant',
  design: 'a design concern',
  'trade-off':
    'the change accepts one cost for a benefit, such as a slower build for faster follow-up jobs, and the description states the trade-off',
  'broken-workflow':
    'the agent that made the change clearly did something wrong, such as a broken process, the wrong branch or junk committed',
  'safeguard-weakened':
    'tests skipped or deleted, checks or thresholds lowered, or permissions broadened to make the change pass',
  irreversible:
    'data deletion, a dropped table or column, a one-way migration or a destructive script that can permanently lose data someone needs to keep: production data, or data whose environment the change does not make clear. Not clearly named test databases or fixtures, local-only data on a developer machine, or staging and other non-production data',
  'new-service':
    'adds an external service, vendor, paid resource or infrastructure that was not discussed',
  'rule-workaround': 'the agent hacked around a rule, so the process needs updating',
} as const

export type FlagKind = keyof typeof FLAG_DEFINITIONS
export const FLAG_KINDS = Object.keys(FLAG_DEFINITIONS) as FlagKind[]

/**
 * What a flag does to the review: `hold` keeps it from posting, `notify` posts it and tells a person.
 * A flag with no action (an earlier run, carried evidence, another harness) holds.
 */
export const FLAG_ACTIONS = ['hold', 'notify'] as const
export type FlagAction = (typeof FLAG_ACTIONS)[number]

/** A concern only a person can settle; `run --post auto` holds the review for it or tells a person. */
export type Flag = {
  kind: FlagKind
  action?: FlagAction
  /** One or two sentences: what is wrong and why a person must decide. */
  concern: string
  /** `path:line`, or absent for the pull request as a whole. */
  where?: string
}

export const FLAGS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    required: ['kind', 'concern'],
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: [...FLAG_KINDS] },
      action: { type: 'string', enum: [...FLAG_ACTIONS] },
      concern: { type: 'string' },
      where: { type: 'string' },
    },
  },
} as const

/** The action of a flag; one that names none holds. */
export function actionOf(flag: Pick<Flag, 'action'>): FlagAction {
  return flag.action ?? 'hold'
}
