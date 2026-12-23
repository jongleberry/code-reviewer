import type { ReviewIo } from './github.mts'
import type { TrustedAuthors } from './trust.mts'

/** What was on the pull request before posting, so only reviews this run created are counted. */
export type Baseline = {
  trusted: TrustedAuthors
  known: ReadonlySet<number>
  /** Whether a body is part `part` of the review being posted for `headSha`. Default: by this reviewer's markers. */
  marks?: (body: string, headSha: string, part: number) => boolean
}

/** Reads who the reviewer is and which reviews exist; undefined when either cannot be read. */
export async function snapshot(io: ReviewIo): Promise<Baseline | undefined> {
  try {
    const trusted = await io.trustedAuthors()
    if (trusted.size === 0) return undefined
    return { trusted, known: new Set((await io.listReviews()).map((review) => review.id)) }
  } catch {
    return undefined
  }
}
