import { WRITES } from './command-pr-write.mts'

export const PR_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  repo: { type: 'string' },
  since: { type: 'string' },
  'since-base': { type: 'string' },
  'since-review': { type: 'boolean' },
  'since-time': { type: 'string' },
  marker: { type: 'string' },
  login: { type: 'string', multiple: true },
  numbered: { type: 'boolean' },
  tree: { type: 'string' },
  generated: { type: 'string', multiple: true },
  out: { type: 'string' },
  review: { type: 'string' },
  'dry-run': { type: 'boolean' },
  thread: { type: 'string', multiple: true },
  'body-file': { type: 'string' },
} as const

type Option = keyof typeof PR_OPTIONS

const ACTIONS = ['diff', 'classify-push', 'context', 'last-review', ...WRITES] as const
type Action = (typeof ACTIONS)[number]
export const isAction = (value: string | undefined): value is Action =>
  ACTIONS.some((action) => action === value)

const REVIEWER: readonly Option[] = ['marker', 'login']
const TAKES: Record<Action, readonly Option[]> = {
  diff: [
    'since',
    'since-base',
    'since-review',
    ...REVIEWER,
    'numbered',
    'tree',
    'generated',
    'out',
  ],
  'classify-push': ['since', 'since-review', ...REVIEWER, 'tree'],
  context: ['since-review', 'since-time', ...REVIEWER, 'out'],
  'last-review': REVIEWER,
  post: [...REVIEWER, 'review', 'dry-run'],
  reply: ['thread', 'body-file'],
  resolve: ['thread'],
}

/** Refuses an option that would have no effect, so a caller does not wait for what it asked for. */
export function checkOptions(action: Action, values: Partial<Record<Option, unknown>>): void {
  const given = Object.keys(values) as Option[]
  const unused = given.find((name) => name !== 'repo' && !TAKES[action].includes(name))
  if (unused !== undefined) throw new Error(`pr ${action} does not take --${unused}.`)
  if (action !== 'diff' && action !== 'classify-push') return
  const comparesReview = values['since-review'] === true
  if (values['since-base'] !== undefined && values.since === undefined && !comparesReview) {
    throw new Error('--since-base needs --since or --since-review.')
  }
  const reviewer = REVIEWER.find((name) => values[name] !== undefined)
  if (reviewer !== undefined && !comparesReview) {
    throw new Error(`--${reviewer} needs --since-review.`)
  }
}
