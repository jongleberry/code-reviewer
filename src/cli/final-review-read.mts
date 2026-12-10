import { splitRepo } from '../gh-cli/index.mts'
import type { PullTarget } from '../review/index.mts'
import { MARKER_RE } from '../review/markers.mts'
import { isTrustedAuthor, type TrustedAuthors } from '../review/trust.mts'
import type { ReviewDeps } from './deps.mts'

export type PullRead = {
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  headRefOid: string
  labels: { nodes: Array<{ name: string }> }
  reviews: {
    nodes: Array<{
      state: string
      body: string
      author: { login: string; __typename: string } | null
      commit: { oid: string } | null
    }>
  }
}

const QUERY = `query($owner: String!, $name: String!, $pr: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      state
      headRefOid
      labels(first: 100) { nodes { name } }
      reviews(last: 100) { nodes { state body author { __typename login } commit { oid } } }
    }
  }
}`

/** The head, labels and reviews of one pull request, in one GraphQL call. */
export async function readPull(deps: ReviewDeps, target: PullTarget): Promise<PullRead> {
  const { owner, name } = splitRepo(target.repo)
  const out = await deps.runner(
    owner,
    name,
  )([
    'api',
    'graphql',
    '-f',
    `query=${QUERY}`,
    '-f',
    `owner=${owner}`,
    '-f',
    `name=${name}`,
    '-F',
    `pr=${target.pr}`,
  ])
  const found = (
    JSON.parse(out) as { data?: { repository?: { pullRequest?: PullRead | null } | null } }
  ).data?.repository?.pullRequest
  if (found === undefined || found === null) throw new Error('pull request not found.')
  return found
}

/** The state of the newest review by the reviewer's own identity on `head`; undefined when there is none. */
export function botReviewState(
  pull: PullRead,
  trusted: TrustedAuthors,
  head: string,
  /** Under App auth only an App's review counts: a user whose login equals the slug does not. */
  appOnly: boolean,
): string | undefined {
  return pull.reviews.nodes
    .filter(
      (review) =>
        review.state !== 'PENDING' &&
        review.commit?.oid.toLowerCase() === head.toLowerCase() &&
        // Under the `gh` login a thread reply is a review by the same login; only the reviewer's
        // own review carries the marker for this head.
        MARKER_RE.exec(review.body)?.[1] === head.toLowerCase() &&
        isTrustedAuthor(review.author?.login, trusted) &&
        (!appOnly ||
          review.author?.__typename === 'Bot' ||
          review.author?.login.toLowerCase().endsWith('[bot]') === true),
    )
    .at(-1)?.state
}
