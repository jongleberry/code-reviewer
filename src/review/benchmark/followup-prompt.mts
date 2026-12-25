import type { FollowUpContext } from '../context.mts'
import { renderFollowUpContext } from '../context-render.mts'
import type { Finding } from '../finding.mts'
import { asFinding, bodyLines } from '../run/body-carry.mts'
import { contextFileLine, sinceFileLine } from '../run/pillar-prompt.mts'
import { FIXED_THREADS_LINES, earlierLines, previousLines } from '../run/previous-prompt.mts'
import type { FollowUpCase } from './followup-case.mts'

/** Whether the case stages a since-diff: a follow-up, unless its only earlier review was never posted. */
export function hasSinceDiff(followUp: FollowUpCase | undefined): followUp is FollowUpCase {
  return (
    followUp !== undefined &&
    (followUp.unposted === undefined || followUp.unposted.sha !== undefined)
  )
}

/** The since-diff bullet a pillar gets for a follow-up case; nothing when the case stages no `since/`. */
export function pillarSinceLines(followUp: FollowUpCase | undefined, out: string): string[] {
  return hasSinceDiff(followUp)
    ? [sinceFileLine(out, followUp.previous.sha, followUp.rewritten === true)]
    : []
}

/**
 * The follow-up blocks of the verifier prompt, from the builders a live follow-up uses: the earlier
 * review and its held evidence, the files it reads, and the `fixedThreadIds` instruction.
 */
export function followUpLines(followUp: FollowUpCase, out: string, first = 0): string[] {
  const bodies = followUp.bodyFindings ?? []
  const { unposted, previous } = followUp
  const carried = (sha: string, postedSha?: string) =>
    earlierLines({
      sha,
      verdict: previous.verdict,
      first,
      count: bodies.length,
      push: unposted?.push ?? null,
      ...(postedSha === undefined ? {} : { postedSha }),
      questions: [],
      held: unposted?.sha === undefined ? (followUp.held ?? []) : [],
    })
  // The only earlier review was never posted, and `prepare` carried it: no since-diff and no threads.
  if (unposted !== undefined && unposted.sha === undefined) return carried(previous.sha)
  return [
    ...previousLines(previous, followUp.held ?? [], followUp.rewritten === true),
    contextFileLine(out),
    sinceFileLine(out, previous.sha, followUp.rewritten === true),
    ...FIXED_THREADS_LINES,
    ...(unposted?.sha === undefined
      ? bodyLines(
          bodies.length === 0 ? undefined : { sha: previous.sha, first, count: bodies.length },
        )
      : carried(unposted.sha, previous.sha)),
  ]
}

/** The case's earlier findings with no thread as the input findings a live run appends after the others. */
export function followUpBodyInputs(followUp: FollowUpCase | undefined): Finding[] {
  // `parseFollowUp` has already checked that each one reads as a finding.
  return (followUp?.bodyFindings ?? []).map((entry) => asFinding(entry) as Finding)
}

/** `context.md` as a live follow-up renders it, so the verifier sees the unresolved threads with their ids. */
export function followUpContextText(
  followUp: FollowUpCase,
  title: string,
  description: string,
): string {
  const { previous } = followUp
  const context: FollowUpContext = {
    title,
    author: 'author',
    intent: { body: description, issues: [] },
    headSha: 'head',
    baseSha: 'base',
    lines: 0,
    reviewedSha: previous.sha,
    verdict: previous.verdict,
    effort: previous.mode,
    commitsSince: ['Address review comments'],
    unread: { threads: 0, ownReview: false },
    olderSkipped: false,
    // Findings of an unposted review are not in the conversation; they are input findings only.
    unresolved: [
      ...followUp.unresolved,
      ...(followUp.unposted === undefined ? (followUp.bodyFindings ?? []) : []),
    ],
    priorQuestions: [],
    answeredQuestions: [],
    others: [],
    othersDropped: 0,
    restatable: [],
    answerable: [],
  }
  return renderFollowUpContext(context)
}
