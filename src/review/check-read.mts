import type { GhAuth, RunTextCommand } from '../gh-cli/index.mts'
import type { CheckRunConclusion } from './check-run.mts'
import { listCheckRuns } from './check-run-find.mts'
import { isTrustedAuthor, type TrustedAuthors } from './trust.mts'

/** What this reviewer's check says about a head; `unreadable` is an error, never a guess. */
export type CheckState =
  | { kind: 'none' }
  | { kind: 'in_progress' }
  | { kind: 'completed'; conclusion: CheckRunConclusion }
  | { kind: 'unreadable'; reason: string }

type Read = {
  mode: GhAuth['mode']
  run: RunTextCommand
  repo: string
  name: string
  headSha: string
  /** The App's `<slug>[bot]` login, to tell its check run from another App's of the same name. */
  appLogin?: () => Promise<string | undefined>
  /** The logins whose statuses count under the `gh` login: any pusher can write one with our context. */
  trusted: () => Promise<TrustedAuthors>
}

type Status = { id: number; state: string; login: string | null }

const FROM_STATE: Record<string, CheckState> = {
  pending: { kind: 'in_progress' },
  success: { kind: 'completed', conclusion: 'success' },
  failure: { kind: 'completed', conclusion: 'failure' },
  error: { kind: 'completed', conclusion: 'cancelled' },
}

async function readCommitStatus(input: Read): Promise<CheckState> {
  const trusted = await input.trusted()
  if (trusted.size === 0)
    throw new Error('the reviewer identity is unknown, so no status is trusted')
  const out = await input.run([
    'api',
    '--paginate',
    `repos/${input.repo}/commits/${input.headSha}/statuses?per_page=100`,
    '-q',
    `.[] | select(.context == ${JSON.stringify(input.name)}) | {id, state, login: .creator.login} | @json`,
  ])
  const own = out
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Status)
    .filter((status) => isTrustedAuthor(status.login, trusted))
    .sort((a, b) => b.id - a.id)[0]
  if (own === undefined) return { kind: 'none' }
  return (
    FROM_STATE[own.state] ?? { kind: 'unreadable', reason: `unknown status state ${own.state}` }
  )
}

async function readCheckRun(input: Read): Promise<CheckState> {
  const [newest] = await listCheckRuns(input, input.name, input.headSha)
  if (newest === undefined) return { kind: 'none' }
  if (newest.status !== 'completed') return { kind: 'in_progress' }
  return { kind: 'completed', conclusion: newest.conclusion as CheckRunConclusion }
}

/**
 * The newest check this reviewer wrote at the head: its check run under App auth, its commit
 * status under the `gh` login. It fails closed: a lookup that errors is `unreadable` with the
 * reason, so a caller can neither approve on it nor decide that nothing was written.
 */
export async function readCheck(input: Read): Promise<CheckState> {
  try {
    return input.mode === 'app' ? await readCheckRun(input) : await readCommitStatus(input)
  } catch (error) {
    return { kind: 'unreadable', reason: error instanceof Error ? error.message : String(error) }
  }
}

const POSTED: readonly CheckRunConclusion[] = ['success', 'neutral', 'failure', 'skipped']

/** Whether posting finished at the head: the check is completed with a verdict's conclusion, not cancelled or held. */
export function postingFinished(check: CheckState): boolean {
  return check.kind === 'completed' && POSTED.includes(check.conclusion)
}

/** One word for the status output: what was read, or why it could not be. */
export function describeCheck(check: CheckState): string {
  switch (check.kind) {
    case 'none':
      return 'none'
    case 'in_progress':
      return 'in_progress'
    case 'completed':
      return check.conclusion
    case 'unreadable':
      return `unreadable: ${check.reason}`
  }
}
