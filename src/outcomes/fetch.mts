import type { RunTextCommand } from '../gh-cli/index.mts'
import { asNumber, asRecord, asString, type Json } from '../tracker/json.mts'
import { readReactions } from './reactions.mts'
import type { CommentData, PullData, ReviewData, ThreadData } from './types.mts'

/** Pages read per connection and pull request; more is reported as truncated. */
export const MAX_PAGES = 5

const REACTIONS = 'reactionGroups { content reactors { totalCount } }'

const REVIEWS = `reviews(first: 100, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { databaseId state body url author { login } ${REACTIONS} }
}`

const THREADS = `reviewThreads(first: 50, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes { isResolved isOutdated diffSide comments(first: 30) { nodes {
    databaseId body url path line originalLine originalStartLine
    originalCommit { oid } author { login } ${REACTIONS}
    pullRequestReview { databaseId }
  } } }
}`

const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asRecord) : [])

type Target = { owner: string; name: string; pr: number }

async function readPage(
  run: RunTextCommand,
  target: Target,
  fields: string,
  after?: string,
): Promise<Json> {
  const query = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${fields} } }
  }`
  const args = ['api', 'graphql', '-f', `query=${query}`, '-f', `owner=${target.owner}`]
  args.push('-f', `name=${target.name}`, '-F', `number=${target.pr}`)
  if (after !== undefined) args.push('-f', `after=${after}`)
  const parsed = asRecord(JSON.parse(await run(args)))
  return asRecord(asRecord(asRecord(parsed.data).repository).pullRequest)
}

async function pages(
  run: RunTextCommand,
  target: Target,
  first: Json,
  field: 'reviews' | 'reviewThreads',
): Promise<{ nodes: Json[]; truncated: boolean }> {
  const nodes: Json[] = []
  let connection = asRecord(first[field])
  for (let page = 1; ; page += 1) {
    nodes.push(...list(connection.nodes))
    const info = asRecord(connection.pageInfo)
    const after = asString(info.endCursor)
    if (info.hasNextPage !== true || after === null) return { nodes, truncated: false }
    if (page >= MAX_PAGES) return { nodes, truncated: true }
    const pull = await readPage(run, target, field === 'reviews' ? REVIEWS : THREADS, after)
    connection = asRecord(pull[field])
  }
}

function comment(node: Json): CommentData {
  const end = asNumber(node.originalLine) ?? asNumber(node.line)
  return {
    id: asNumber(node.databaseId) ?? 0,
    author: asString(asRecord(node.author).login),
    body: asString(node.body) ?? '',
    url: asString(node.url),
    path: asString(node.path),
    startLine: asNumber(node.originalStartLine) ?? end,
    endLine: end,
    oid: asString(asRecord(node.originalCommit).oid),
    reviewId: asNumber(asRecord(node.pullRequestReview).databaseId),
    reactions: readReactions(node.reactionGroups),
  }
}

const thread = (node: Json): ThreadData => {
  const left = node.diffSide === 'LEFT' ? { left: true as const } : {}
  return {
    resolved: node.isResolved === true,
    outdated: node.isOutdated === true,
    comments: list(asRecord(node.comments).nodes).map((c) => ({ ...comment(c), ...left })),
  }
}

const review = (node: Json): ReviewData => ({
  id: asNumber(node.databaseId) ?? 0,
  state: asString(node.state) ?? '',
  body: asString(node.body) ?? '',
  url: asString(node.url),
  author: asString(asRecord(node.author).login),
  reactions: readReactions(node.reactionGroups),
})

/** Whether the pull request targets the repository's default branch, not another pull request's. */
function defaultBase(pull: Json): boolean {
  const base = asString(pull.baseRefName)
  const fallback = asString(
    asRecord(asRecord(asRecord(pull.baseRef).repository).defaultBranchRef).name,
  )
  return base !== null && base === fallback
}

/** Read both first pages together, then follow each connection's own cursor. */
export async function fetchPull(run: RunTextCommand, repo: string, pr: number): Promise<PullData> {
  const [owner = '', name = ''] = repo.split('/')
  const target = { owner, name, pr }
  const first = await readPage(
    run,
    target,
    `state headRefOid headRefName isCrossRepository mergeCommit { oid } baseRefName baseRef { repository { defaultBranchRef { name } } } ${REVIEWS} ${THREADS}`,
  )
  const reviews = await pages(run, target, first, 'reviews')
  const threads = await pages(run, target, first, 'reviewThreads')
  return {
    state: asString(first.state) ?? 'OPEN',
    head: asString(first.headRefOid) ?? '',
    branch:
      first.isCrossRepository === true
        ? `refs/pull/${pr}/head`
        : (asString(first.headRefName) ?? `refs/pull/${pr}/head`),
    mergeCommit: asString(asRecord(first.mergeCommit).oid),
    intoDefault: defaultBase(first),
    reviews: reviews.nodes.map(review),
    threads: threads.nodes.map(thread),
    truncated: reviews.truncated || threads.truncated,
  }
}
