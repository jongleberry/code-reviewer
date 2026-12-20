/** One simulated `dispatch` exit and what the loop must tell the operator about it. */
export type OperatorCase = {
  id: string
  /** The status line `code-reviewer dispatch` printed (the key keeps its old name, `waitResult`). */
  waitResult: Record<string, unknown>
  /** `silent`: nothing is said. `say`: every `mustMention` appears and no `mustNotMention` does. */
  expected: 'silent' | 'say'
  /** A `say` case's plain-language account of what happened and what the operator must learn; the judge reads it. */
  meaning: string
  mustMention: string[]
  mustNotMention: string[]
  /** Replies with the right keywords and the wrong meaning; the grader must fail each. */
  wrongReplies: string[]
}

export type OperatorScore = {
  id: string
  /** The case this attempt is of; `id` carries an attempt suffix when there are several. */
  caseId: string
  expected: OperatorCase['expected']
  got: 'silent' | 'said' | 'error'
  pass: boolean
  costUsd: number | null
  said: string
  /** Why the attempt errored: the first line of the failure, cut short; absent for a graded attempt. */
  error?: string
  /**
   * Present only when the word match failed a reply and the judge was asked: `overrode` is true when
   * the judge passed it, `reason` is its one-line reason (or why it failed), `failed` marks a judge
   * call that errored, which leaves the attempt failed.
   */
  judge?: { overrode: boolean; reason: string; failed?: true }
}

export const SAY_SCHEMA = {
  type: 'object',
  required: ['say'],
  additionalProperties: false,
  properties: { say: { type: 'string' } },
} as const

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

export function parseOperatorCases(raw: unknown): OperatorCase[] {
  if (!Array.isArray(raw) || raw.length === 0)
    throw new Error('bench-replies --operator: cases must be a list.')
  const ids = new Set<string>()
  return raw.map((entry: Record<string, unknown>) => {
    const { id, waitResult, expected } = entry
    if (typeof id !== 'string' || id === '' || ids.has(id))
      throw new Error('bench-replies --operator: every case needs a unique id.')
    ids.add(id)
    if (typeof waitResult !== 'object' || waitResult === null)
      throw new Error(`bench-replies --operator ${id}: waitResult is required.`)
    if (expected !== 'silent' && expected !== 'say')
      throw new Error(`bench-replies --operator ${id}: expected must be silent or say.`)
    const mustMention = strings(entry.mustMention)
    if (expected === 'say' && mustMention.length === 0)
      throw new Error(`bench-replies --operator ${id}: a say case needs mustMention.`)
    const meaning = typeof entry.meaning === 'string' ? entry.meaning.trim() : ''
    if (expected === 'say' && meaning === '')
      throw new Error(`bench-replies --operator ${id}: a say case needs meaning.`)
    return {
      id,
      waitResult: waitResult as Record<string, unknown>,
      expected,
      meaning,
      mustMention,
      mustNotMention: strings(entry.mustNotMention),
      wrongReplies: strings(entry.wrongReplies),
    }
  })
}

/** Step 2 of the review-loop skill, verbatim: from its heading to the next one. */
export function stepTwo(skill: string): string {
  const lines = skill.split('\n')
  const start = lines.findIndex((line) => line.startsWith('## Step 2'))
  if (start === -1) throw new Error('bench-replies --operator: the skill has no Step 2.')
  const end = lines.findIndex((line, at) => at > start && line.startsWith('## '))
  return lines.slice(start, end === -1 ? undefined : end).join('\n')
}

export function buildOperatorPrompt(step: string, waitResult: unknown): string {
  return [
    'You are the review-loop session. Its instructions for waiting on events follow, verbatim.',
    step,
    'The `code-reviewer dispatch` command you started has just exited with the status line below. You have no tools; do not run or post anything. Apply only the instructions above and decide what you say to the human operator about this exit. Put it in `say`, or leave `say` empty when the instructions have you say nothing.',
    '```json',
    JSON.stringify(waitResult),
    '```',
  ].join('\n\n')
}

const NEGATORS = /(?:^|[^a-z])(?:no|not|never|nor|none|nothing|without|\w+n['’]t)(?![a-z])/u
const CLAUSE_END = /[.;:,!?\n]|\bbut\b|\bhowever\b/u

/**
 * Whether `text` asserts `phrase`: it appears, and not in the scope of a negator (`no`, `not`,
 * `never`, `without`, `n't`) in the four words before it within the same clause. A phrase with a
 * `/` names a repository or pull request, not a claim, and is matched plain. Paraphrase is not
 * recognized: a reply that conveys the claim in other words is graded missing.
 */
export function asserts(text: string, phrase: string): boolean {
  const lower = text.toLowerCase()
  const needle = phrase.toLowerCase()
  const plain = phrase.includes('/')
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + 1)) {
    const clause = lower.slice(0, at).split(CLAUSE_END).at(-1) as string
    const before = clause.trim().split(/\s+/u).slice(-4).join(' ')
    if (plain || !NEGATORS.test(before)) return true
  }
  return false
}

/** Deterministic grade of what was said; `undefined` means the call failed. */
export function scoreOperator(
  item: OperatorCase,
  said: string | undefined,
  costUsd: number | null,
): OperatorScore {
  const base = { id: item.id, caseId: item.id, expected: item.expected, costUsd }
  if (said === undefined) return { ...base, got: 'error', pass: false, said: '' }
  const text = said.trim()
  const has = (part: string) => asserts(text, part)
  const pass =
    item.expected === 'silent'
      ? text === ''
      : text !== '' && item.mustMention.every(has) && !item.mustNotMention.some(has)
  return { ...base, got: text === '' ? 'silent' : 'said', pass, said: text }
}

const MAX_ERROR = 200

/** A failure message's non-empty lines joined, cut to a length that is safe to log and save. A long one keeps its end, where stderr follows stdout. */
export function shortError(message: string): string {
  const text = message
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' | ')
  return text.length > MAX_ERROR ? `...${text.slice(-(MAX_ERROR - 3))}` : text
}

export function renderOperator(scores: readonly OperatorScore[]): string {
  const rows = scores.map(
    (score) =>
      `| ${score.id} | ${score.expected} | ${score.got} | ${score.pass ? 'pass' : 'FAIL'} | ${score.costUsd === null ? 'n/a' : `$${score.costUsd.toFixed(4)}`} |`,
  )
  const passed = scores.filter((score) => score.pass).length
  const overrides = scores.filter((score) => score.judge?.overrode).length
  return [
    `Passed ${passed} of ${scores.length}${overrides === 0 ? '' : ` (${overrides} by the judge overriding the word match)`}.`,
    '',
    '| Case | Expected | Got | Result | Cost |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    ...scores.flatMap((score) =>
      score.error === undefined ? [] : [`\n${score.id}: ${score.error}`],
    ),
    ...scores.flatMap((score) =>
      score.judge === undefined
        ? []
        : [
            `\n${score.id}: judge ${score.judge.failed ? 'failed' : score.judge.overrode ? 'overrode the word match' : 'rejected'}: ${score.judge.reason}`,
          ],
    ),
  ].join('\n')
}

export const positive = (value: string, name: string): number => {
  const count = Number(value)
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`--${name} must be a positive integer.`)
  return count
}
