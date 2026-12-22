import type { RunTextCommand } from '../gh-cli/index.mts'
import { groupStacks } from './queue-stack.mts'
import type { LabelNames } from './settings.mts'

export type QueueEntry = {
  repo: string
  pr: number
  headSha: string
  state: 'requested' | 'in-progress' | 'held'
  isDraft: boolean
  updatedAt: string
  url: string
  /** Set on a pull request that already merged: it is reviewed after the fact and blocks nothing. */
  merged?: true
  /** Set on a `held` entry that this machine's tracker also knows: the run directory of its unposted review of this head. */
  runDir?: string
  /** Set on a `held` entry with a `runDir` whose hold includes `incomplete`: what each pillar's gap was. */
  incomplete?: string[]
  /** Set with `incomplete`: every rule that held the review, plus `unknown-rules` when the record is not of this draft. */
  held?: string[]
  /** Set with `incomplete` when `covered.md` in `runDir` records that the gap is covered. */
  covered?: true
  /** Set when the pull request is in a stack: the bottom pull request, its place, the stack size. */
  stack?: { root: number; position: number; size: number }
  /** Set when the open pull requests could not be read, so whether this one sits in a stack is unknown. */
  stackUnknown?: true
}

const OWNER_RE = /^[A-Za-z0-9_.-]+$/u
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u

const QUERY = `query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        number url isDraft updatedAt headRefOid
        repository { nameWithOwner }
      }
    }
  }
}`

type Node = {
  number?: number
  url?: string
  isDraft?: boolean
  updatedAt?: string
  headRefOid?: string
  repository?: { nameWithOwner?: string }
}

/** The search qualifier for one owner, or for specific repositories. */
export function scopeQualifier(owner: string, repos: readonly string[]): string {
  if (repos.length > 0) {
    for (const repo of repos) if (!REPO_RE.test(repo)) throw new Error(`Invalid repo: ${repo}`)
    return repos.map((repo) => `repo:${repo}`).join(' ')
  }
  assertOwner(owner)
  return `org:${owner}`
}

export function assertOwner(owner: string): void {
  if (!OWNER_RE.test(owner)) throw new Error('--owner must be a GitHub login.')
}

async function search(
  run: RunTextCommand,
  scope: string,
  label: string,
  state: 'requested' | 'in-progress' | 'held',
  merged = false,
): Promise<QueueEntry[]> {
  const q = `${scope} is:pr is:${merged ? 'merged' : 'open'} label:"${label}" sort:updated-asc`
  const out = await run(['api', 'graphql', '-f', `query=${QUERY}`, '-f', `q=${q}`])
  const nodes = (JSON.parse(out) as { data: { search: { nodes: Node[] } } }).data.search.nodes
  return nodes.flatMap((node) =>
    node.number === undefined || node.repository?.nameWithOwner === undefined
      ? []
      : [
          {
            repo: node.repository.nameWithOwner,
            pr: node.number,
            headSha: node.headRefOid ?? '',
            state,
            isDraft: node.isDraft === true,
            updatedAt: node.updatedAt ?? '',
            url: node.url ?? '',
            ...(merged ? { merged: true as const } : {}),
          },
        ],
  )
}

/**
 * The fallback intake when hook-harness is unavailable or reports a gap: open pull requests that
 * request a review, plus ones left in progress (a restart abandoned them), oldest first. A merged
 * pull request is listed too (marked `merged`) when it carries one of the three labels; no
 * other merged pull request is searched. Whether its merged head already has a review is `listQueueFor`'s check.
 * `labels` is one label set, so callers group repositories that share one.
 */
export async function listQueue(
  run: RunTextCommand,
  owner: string,
  repos: readonly string[],
  labels: Pick<LabelNames, 'requested' | 'processing' | 'held'>,
): Promise<QueueEntry[]> {
  const scope = scopeQualifier(owner, repos)
  // Each label is searched on open and on merged pull requests: a post-merge review killed after
  // its claim carries the in-progress or held label, and must be listed again.
  const both = async (label: string, state: QueueEntry['state']) =>
    (
      await Promise.all([search(run, scope, label, state), search(run, scope, label, state, true)])
    ).flat()
  const [requested, inProgress, held] = await Promise.all([
    both(labels.requested, 'requested'),
    both(labels.processing, 'in-progress'),
    both(labels.held, 'held'),
  ])
  // A pull request carrying `held` is held whatever else it carries: a person's re-request does not
  // make it claimable, and another machine's hold has no run directory here.
  const key = (entry: QueueEntry) => `${entry.repo}#${entry.pr}`
  const heldKeys = new Set(held.map(key))
  const rest = [...inProgress, ...requested].filter((entry) => !heldKeys.has(key(entry)))
  return groupStacks(run, [...rest, ...held])
}
