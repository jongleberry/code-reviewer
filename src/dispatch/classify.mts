import { RUN_EXIT, type RunLine } from '../run/output.mts'

/** What a person has to act on. A routine post has none of these. */
export type AttentionKind =
  | 'held'
  | 'failed'
  | 'usage-limit'
  | 'configuration'
  | 'flagged'
  | 'problems'
  | 'post-merge-findings'
  | 'reply-held'
  | 'reply-failed'

export type Attention = {
  kind: AttentionKind
  repo: string | null
  pr: number | null
  reason: string
  /** The outbox file with the run's full JSON line. */
  outbox: string | null
}

/** `run` says this when it cannot tell whether the review posted; a retry could post twice. */
const MAY_HAVE_POSTED = 'may or may not have posted'

/** A failed run is retried once, unless a usage limit parked it or it may have posted. */
export const isRetryable = (line: RunLine): boolean =>
  line.exitCode === RUN_EXIT.failed &&
  line.usageLimit === null &&
  !(line.reason ?? '').includes(MAY_HAVE_POSTED)

const reasonOf = (line: RunLine) => line.reason ?? line.attention.join('; ')

const findingsOf = (line: RunLine) =>
  line.findings === null
    ? 0
    : line.findings.blocking + line.findings.high + line.findings.medium + line.findings.low

/**
 * Sorts a finished run into routine (undefined) or something for a person, as the review-loop skill
 * lists them. `retried` is true when this is the second attempt, so a retry that does not post fails.
 */
export function classify(
  line: RunLine,
  retried: boolean,
): { kind: AttentionKind; reason: string } | undefined {
  switch (line.exitCode) {
    case RUN_EXIT.held:
      return { kind: 'held', reason: reasonOf(line) }
    case RUN_EXIT.precondition:
      return { kind: 'configuration', reason: reasonOf(line) }
    case RUN_EXIT.failed:
      return line.usageLimit === null
        ? { kind: 'failed', reason: reasonOf(line) }
        : { kind: 'usage-limit', reason: reasonOf(line) }
    case RUN_EXIT.noop:
      // A retry that finds the finished review still unposted did not recover.
      return retried ? { kind: 'failed', reason: reasonOf(line) } : undefined
    case RUN_EXIT.posted:
      if (line.postMerge && (findingsOf(line) > 0 || (line.questions ?? 0) > 0))
        return {
          kind: 'post-merge-findings',
          reason: `${findingsOf(line)} findings, ${line.questions ?? 0} questions, verdict ${line.verdict ?? 'none'}: ${line.reviewUrl ?? 'no review url'}`,
        }
      if (line.attention.length > 0) return { kind: 'flagged', reason: line.attention.join('; ') }
      if (line.problems.length > 0) return { kind: 'problems', reason: line.problems.join('; ') }
      return undefined
  }
}
