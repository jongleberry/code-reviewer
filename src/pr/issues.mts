import type { PrConversation } from '../review/context-query.mts'
import type { IssueText } from '../review/issues.mts'
import { descriptionRepositories, readIssueTexts, type LinkReads } from '../review/links-issues.mts'
import { extractRefs, refKey, type Ref } from '../review/links-refs.mts'

export type LinkedIssue = IssueText & {
  /** Merging the pull request closes it. */
  closes: boolean
}

/** The issues the pull request closes, then those its description names, up to `max`. */
export async function linkedIssues(io: LinkReads, pull: PrConversation, max: number) {
  const { repo } = io.self
  const closing = pull.closingIssuesReferences.nodes.map((issue): Ref => ({
    repo: issue.repository?.nameWithOwner ?? repo,
    number: issue.number,
  }))
  const closes = new Set(closing.map(refKey))
  const repositories = await descriptionRepositories(io, pull.body)
  const named = extractRefs(pull.body, io.self, repositories.found)
  const refs = [...closing, ...named.filter((ref) => !closes.has(refKey(ref)))]
  const { issues, problems } = await readIssueTexts(io, refs.slice(0, max))
  const cut = refs.length > max ? [`Only ${max} of ${refs.length} linked issues were read.`] : []
  return {
    issues: issues.map((issue) => ({ ...issue, closes: closes.has(issue.ref) })),
    problems: [...repositories.problems, ...problems, ...cut],
  }
}
