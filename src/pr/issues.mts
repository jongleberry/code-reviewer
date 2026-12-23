import type { PrConversation } from '../review/context-query.mts'
import type { IssueText } from '../review/issues.mts'
import {
  closingRefs,
  descriptionRepositories,
  readIssueTexts,
  refsBeyond,
  type LinkReads,
} from '../review/links-issues.mts'
import { extractRefs, refKey } from '../review/links-refs.mts'

export type LinkedIssue = IssueText & {
  /** Merging the pull request closes it. */
  closes: boolean
}

/** The issues the pull request closes, then those its description names, up to `max`. */
export async function linkedIssues(io: LinkReads, pull: PrConversation, max: number) {
  const closing = closingRefs(pull, io.self.repo)
  const closes = new Set(closing.map(refKey))
  const repositories = await descriptionRepositories(io, pull.body)
  const named = extractRefs(pull.body, io.self, repositories.found)
  const refs = [...closing, ...refsBeyond(named, closing)]
  const { issues, problems } = await readIssueTexts(io, refs.slice(0, max))
  const cut = refs.length > max ? [`Only ${max} of ${refs.length} linked issues were read.`] : []
  return {
    issues: issues.map((issue) => ({ ...issue, closes: closes.has(issue.ref) })),
    problems: [...repositories.problems, ...problems, ...cut],
  }
}
