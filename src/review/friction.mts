/**
 * Friction: something about the reviewer itself that made a review harder or worse, reported by a
 * model step that met it. It is for the person who improves the reviewer, never for the author:
 * it is not posted, and it changes no verdict, hold rule or review text.
 */

/** The kinds of friction, each with the one-line definition the prompts give it. */
export const FRICTION_DEFINITIONS = {
  'rule-unreadable': 'a rule source or skill the step was told to use could not be opened or read',
  'rule-conflict': 'two rule sources or skills the step had to follow contradict each other',
  'missing-context': 'context the step needed was not in its inputs and it could not get it',
  'tool-denied': 'a tool or command the step needed was denied or failed',
  'unclear-instruction': 'an instruction in the prompt was unclear or conflicted with another',
  'too-large': 'a file or input was too large to read in full',
  other: 'friction of the reviewer that none of the kinds above names',
} as const

export type FrictionKind = keyof typeof FRICTION_DEFINITIONS
export const FRICTION_KINDS = Object.keys(FRICTION_DEFINITIONS) as FrictionKind[]

/** What one step may report: at most this many entries of at most this many characters each. */
export const FRICTION_MAX_PER_STEP = 3
export const FRICTION_WHAT_MAX = 240
/** What one review keeps across all its steps. */
export const FRICTION_MAX_PER_REVIEW = 12

/** One thing a step reported. */
export type Friction = { kind: FrictionKind; what: string }

/** A step's friction as the report and `run` carry it; `step` is `prepare`, `verifier` or `pillar:<name>`. */
export type FrictionRow = Friction & { step: string }

export const FRICTION_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    required: ['kind', 'what'],
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: [...FRICTION_KINDS] },
      what: { type: 'string' },
    },
  },
} as const

/** Model text is untrusted: control characters become spaces, runs of white space collapse, the length is bound. */
function neutralised(text: string, max: number): string {
  const clean = text
    .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

const asEntry = (value: unknown): { kind?: unknown; what?: unknown; step?: unknown } =>
  typeof value === 'object' && value !== null ? value : {}

/**
 * The friction a step reported, checked: anything that is not an entry with text is dropped, a kind
 * outside the list becomes `other`, and the count and length are bound. Absent is the normal case.
 */
export function checkedFriction(raw: unknown): Friction[] {
  const entries: unknown[] = Array.isArray(raw) ? raw : []
  const kept: Friction[] = []
  for (const entry of entries) {
    const { kind, what } = asEntry(entry)
    const text = typeof what === 'string' ? neutralised(what, FRICTION_WHAT_MAX) : ''
    if (text === '') continue
    const known = FRICTION_KINDS.find((candidate) => candidate === kind)
    kept.push({ kind: known ?? 'other', what: text })
    if (kept.length === FRICTION_MAX_PER_STEP) break
  }
  return kept
}

/** The most characters of the reason a step gives for not finishing; the text is diagnostic only. */
export const UNFINISHED_REASON_MAX = 240

/**
 * What a step said about finishing its assigned patches: `complete: false` is its own report that
 * it did not review all of them, and the result is its reason (bound, model text neutralised).
 * Absent, `true` or any other value means complete, so a harness that omits the field changes nothing.
 */
export function checkedUnfinished(structured: {
  complete?: unknown
  incompleteReason?: unknown
}): string | undefined {
  if (structured.complete !== false) return undefined
  const reason =
    typeof structured.incompleteReason === 'string'
      ? neutralised(structured.incompleteReason, UNFINISHED_REASON_MAX)
      : ''
  return reason === '' ? 'the pillar reported it did not review every changed patch' : reason
}

/** The rows of a review, each step's entries in order, bound to the review's limit. */
export function frictionRows(
  steps: ReadonlyArray<{ step: string; friction: readonly Friction[] | undefined }>,
): FrictionRow[] {
  return steps
    .flatMap(({ step, friction }) => (friction ?? []).map((entry) => ({ step, ...entry })))
    .slice(0, FRICTION_MAX_PER_REVIEW)
}

/** Reads rows from a saved `report.json`, which a person may have edited: bad rows are dropped. */
export function readFrictionRows(raw: unknown): FrictionRow[] {
  const entries: unknown[] = Array.isArray(raw) ? raw : []
  return entries
    .flatMap((entry) => {
      const { step } = asEntry(entry)
      const [row] = checkedFriction([entry])
      return typeof step === 'string' && step.trim() !== '' && row !== undefined
        ? [{ step: neutralised(step, 60), ...row }]
        : []
    })
    .slice(0, FRICTION_MAX_PER_REVIEW)
}
