import { parseBodyFindings } from '../review/body-findings.mts'
import type { PrReview } from '../review/context-query.mts'
import { isMarkedReview } from '../review/context.mts'
import { postedText } from '../review/context/unchecked-blocker.mts'
import { parseInlineHead } from '../review/finding-head.mts'
import { latestInstance } from '../review/last-review.mts'
import { MARKER_RE } from '../review/markers.mts'
import { withoutSnapNote } from '../review-payload/remap.mts'
import {
  assertMarkerName,
  readFindingMarkers,
  readReviewMarker,
  type MarkedFinding,
  type MarkerData,
} from './markers.mts'

/** The marker name that stands for the reviews this package's own reviewer posts. */
export const OWN_MARKER = 'final-review'

export type ReviewFacts = {
  sha: string
  baseSha: string | null
  /** The newest comment the review had read; null when it did not record that. */
  readThrough: string | null
  /** Set by `postReview`; null for a review it did not post. */
  postId: string | null
  verdict: string | null
  data: MarkerData | null
}

/** How one system's reviews are told from others and read. Every review given is by its login. */
export type ReviewFormat = {
  /** Whether the system posted this review, so that its threads are the system's findings. */
  owns(review: PrReview): boolean
  /**
   * What was reviewed; undefined for a review that judged no commit, such as a skip notice.
   * `startsThread` is whether an inline finding was posted with it.
   */
  read(review: PrReview, startsThread: boolean): ReviewFacts | undefined
  /** The review and the further posts it was split over. `own` is oldest first and ends the pull request's list. */
  parts(own: readonly PrReview[], review: PrReview): PrReview[]
  /** A thread's first comment. */
  finding(body: string): MarkedFinding
  /** The findings a review body lists because they have no line in the diff. */
  bodyFindings(body: string): MarkedFinding[]
}

const plainFinding = (body: string): MarkedFinding => ({
  title: null,
  severity: null,
  path: null,
  line: null,
  data: null,
  body,
})

function markedFormat(name: string): ReviewFormat {
  const read = (review: PrReview) => readReviewMarker(name, review.body)
  return {
    owns: (review) => read(review) !== undefined,
    read,
    parts: (_own, review) => [review],
    finding(body) {
      const placed = withoutSnapNote(body)
      return readFindingMarkers(name, placed)[0] ?? plainFinding(placed)
    },
    bodyFindings: (body) => readFindingMarkers(name, body),
  }
}

/** Every review of the login. */
const PLAIN: ReviewFormat = {
  owns: () => true,
  read(review, startsThread) {
    // GitHub also stores a reply in a thread as a comment review with no text; it judged nothing.
    const reply = review.state === 'COMMENTED' && review.body.trim() === '' && !startsThread
    if (reply || review.state === 'PENDING' || review.commit === null) return undefined
    return {
      sha: review.commit.oid,
      baseSha: null,
      readThrough: null,
      postId: null,
      verdict: null,
      data: null,
    }
  },
  parts: (_own, review) => [review],
  finding: plainFinding,
  bodyFindings: () => [],
}

const OWN: ReviewFormat = {
  owns: isMarkedReview,
  read({ body }) {
    const [, sha, verdict] = MARKER_RE.exec(body) ?? []
    if (sha === undefined || verdict === undefined || verdict === 'Skipped') return undefined
    return { sha, baseSha: null, readThrough: null, postId: null, verdict, data: null }
  },
  parts: (own, { body }) => latestInstance(own, MARKER_RE.exec(body)?.[1]),
  finding(body) {
    const head = parseInlineHead(body)
    if (head === undefined) return plainFinding(withoutSnapNote(body))
    const { title, severity, pillar } = head
    return { ...plainFinding(postedText(body)), title, severity, data: { pillar } }
  },
  bodyFindings: (body) =>
    parseBodyFindings(body).map(({ title, severity, path, line, pillar, body: text }) => ({
      title,
      severity,
      path,
      line,
      data: { pillar },
      body: text ?? '',
    })),
}

export function reviewFormat(marker: string | undefined): ReviewFormat {
  if (marker === undefined) return PLAIN
  if (marker === OWN_MARKER) return OWN
  assertMarkerName(marker)
  return markedFormat(marker)
}
