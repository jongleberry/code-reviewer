export const THREAD_COMMENTS = 20
/** Comments read from the end of a thread, past the first `THREAD_COMMENTS`. */
const THREAD_TAIL = 3

/** Reviews per page, newest first. */
const REVIEWS_PAGE = 60
/** Review threads per page, newest first. */
const THREADS_PAGE = 100

const COMMENT_FIELDS = `
              url body createdAt publishedAt isMinimized
              author { login __typename }
              pullRequestReview { id }`
const THREAD_FIELDS = `
          id isResolved isOutdated path line
          resolvedBy { login }
          comments(first: ${THREAD_COMMENTS}) {
            totalCount
            nodes {${COMMENT_FIELDS}
            }
          }
          tail: comments(last: ${THREAD_TAIL}) {
            nodes {${COMMENT_FIELDS}
            }
          }`
const REVIEW_FIELDS = `
          id url state body submittedAt isMinimized
          author { login __typename }
          commit { oid }`

export const CONVERSATION_QUERY = `query($owner: String!, $name: String!, $pr: Int!, $comments: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      url title body headRefOid createdAt isCrossRepository headRefName baseRefOid baseRefName additions deletions
      author { login __typename }
      closingIssuesReferences(first: 20) { nodes { number title body repository { nameWithOwner } } }
      reviews(last: ${REVIEWS_PAGE}) {
        totalCount
        pageInfo { hasPreviousPage startCursor }
        nodes {${REVIEW_FIELDS}
        }
      }
      reviewThreads(last: ${THREADS_PAGE}) {
        totalCount
        pageInfo { hasPreviousPage startCursor }
        nodes {${THREAD_FIELDS}
        }
      }
      comments(last: $comments) { totalCount nodes { url body createdAt isMinimized author { login __typename } } }
      commits(last: 100) { nodes { commit { oid messageHeadline } } }
    }
  }
}`

export function olderQuery(connection: 'reviews' | 'reviewThreads'): string {
  const page = connection === 'reviews' ? REVIEWS_PAGE : THREADS_PAGE
  const fields = connection === 'reviews' ? REVIEW_FIELDS : THREAD_FIELDS
  return `query($owner: String!, $name: String!, $pr: Int!, $before: String!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      ${connection}(last: ${page}, before: $before) {
        pageInfo { hasPreviousPage startCursor }
        nodes {${fields}
        }
      }
    }
  }
}`
}
