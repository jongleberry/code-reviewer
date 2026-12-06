import { ReviewError, parseReviewInput } from '../finding.mts'
import { checkedFriction } from '../friction.mts'
import type { VerifierOutput } from './verifier-run.mts'

/** Validates a verifier's structured output object; shared by the benchmark and `review`. */
export function validateVerifierOutput(value: unknown, inputCount: number): VerifierOutput {
  const structured = value as
    | { summary?: unknown; findings?: unknown; questions?: unknown; flags?: unknown }
    | undefined
    | null
  if (structured === undefined || structured === null || !Array.isArray(structured.findings)) {
    throw new ReviewError('Verifier run returned no structured findings.')
  }
  const raw = structured.findings as Array<{ sources?: unknown } | null>
  const sources = raw.map((entry, index) => {
    const list = entry?.sources
    const valid =
      Array.isArray(list) &&
      list.every((value) => Number.isInteger(value) && value >= 0 && value < inputCount)
    if (!valid) throw new ReviewError(`findings[${index}].sources must list input indexes.`)
    return list as number[]
  })
  const review = parseReviewInput({
    summary: structured.summary,
    findings: raw,
    questions: structured.questions,
    flags: structured.flags,
  })
  const friction = checkedFriction((structured as { friction?: unknown }).friction)
  return {
    summary: review.summary,
    findings: review.findings,
    questions: review.questions,
    ...(review.flags === undefined ? {} : { flags: review.flags }),
    ...(friction.length === 0 ? {} : { friction }),
    sources,
  }
}
