import { GITHUB_BODY_MAX_CHARACTERS } from '../gh-cli/body-length.mts'
import {
  placeReviewComment,
  type CommentableIndex,
  type ReviewComment,
  type SanitizedReview,
} from '../review-payload/index.mts'
import type { ReviewInput, Finding } from './finding.mts'
import { idMarker } from './markers.mts'
import { preExistingSection } from './pre-existing.mts'
import { renderQuestionComment, type Question, type StandingQuestion } from './question.mts'
import {
  actionable,
  renderBodyFinding,
  renderFindingBody,
  renderHeader,
  sortFindings,
  type Standing,
} from './render.mts'

export type BuildLimits = {
  /** Inline comments per posted review; larger reviews are split into parts. */
  maxComments: number
  /** Characters per review body, kept under GitHub's limit. */
  maxBodyChars: number
}

export const DEFAULT_LIMITS: BuildLimits = {
  maxComments: 50,
  maxBodyChars: GITHUB_BODY_MAX_CHARACTERS - 1_536,
}

const TRUNCATED = '\n\n_(truncated to fit GitHub limits)_'
const OFF_DIFF_HEADING = '### Not on a diff line'

function toComment(finding: Finding): ReviewComment | null {
  if (finding.path === undefined || finding.line === undefined) return null
  const side = finding.side ?? 'RIGHT'
  const comment: ReviewComment = {
    path: finding.path,
    line: finding.line,
    side,
    body: renderFindingBody(finding),
  }
  if (finding.startLine === undefined) return comment
  return { ...comment, start_line: finding.startLine, start_side: side }
}

/** Splits findings into placed inline comments and blocks for the review body. */
export function placeFindings(
  findings: readonly (Finding & Standing)[],
  index: CommentableIndex,
): { comments: ReviewComment[]; offDiff: Finding[] } {
  const comments: ReviewComment[] = []
  const offDiff: Finding[] = []
  for (const finding of sortFindings(findings)) {
    if (finding.standing === true) continue
    const comment = toComment(finding)
    const placed = comment === null ? null : placeReviewComment(comment, index)
    if (placed === null) offDiff.push(finding)
    else comments.push(placed)
  }
  return { comments, offDiff }
}

/**
 * One thread for each author question that has none yet, so the author answers where `replies` reads.
 * A question has no file, so its thread sits on the first commentable line of the first changed file
 * that has one; with no such file the question stays in the body only.
 */
export function placeQuestions(
  questions: readonly (Question & StandingQuestion)[],
  paths: readonly string[],
  index: CommentableIndex,
): ReviewComment[] {
  const open = questions.filter((item) => item.askOf === 'author' && item.standing !== true)
  if (open.length === 0) return []
  for (const path of paths) {
    const resolved = index.resolvePath(path)
    if (resolved === undefined) continue
    const line = Math.min(...index.candidates(resolved, 'RIGHT').map((found) => found.line))
    if (Number.isFinite(line)) {
      return open.map((item) => ({
        path: resolved,
        line,
        side: 'RIGHT',
        body: renderQuestionComment(item),
      }))
    }
  }
  return []
}

function fit(block: string, max: number): string {
  if (block.length <= max) return block
  return `${block.slice(0, Math.max(0, max - TRUNCATED.length))}${TRUNCATED}`
}

/** Greedily packs blocks into bodies; the first body starts with `first`. */
export function packBodies(first: string, blocks: readonly string[], max: number): string[] {
  const bodies = [fit(first, max)]
  for (const raw of blocks) {
    const block = fit(raw, max)
    const last = bodies.length - 1
    const joined = `${bodies[last]}\n\n${block}`
    if (joined.length <= max) bodies[last] = joined
    else bodies.push(block)
  }
  return bodies
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size))
  }
  return chunks
}

function partHeader(headSha: string, part: number, total: number): string {
  return `<!-- final-review-part sha=${headSha} part=${part} -->\n**Code review, part ${part} of ${total}** · \`${headSha.slice(0, 12)}\``
}

/**
 * Builds one or more COMMENT reviews for GitHub. Placeable findings become inline comments, the
 * rest go in the body, and anything over the limits continues in additional review parts. `paths`
 * are the files of the whole pull request, for the class line.
 */
export function buildReviews(
  input: ReviewInput,
  headSha: string,
  index: CommentableIndex,
  limits: BuildLimits = DEFAULT_LIMITS,
  paths: readonly string[] = [],
): SanitizedReview[] {
  const { comments: placed, offDiff } = placeFindings(actionable(input.findings), index)
  const comments = [...placed, ...placeQuestions(input.questions, paths, index)]
  const header = renderHeader(input, headSha, paths)
  const blocks = [
    ...(offDiff.length === 0 ? [] : [OFF_DIFF_HEADING, ...offDiff.map(renderBodyFinding)]),
    ...preExistingSection(input.findings),
  ]
  const bodyMax = limits.maxBodyChars - 200
  const bodies = packBodies(header, blocks, bodyMax)
  const commentChunks = chunk(comments, limits.maxComments)
  const total = Math.max(bodies.length, commentChunks.length)
  const reviews: SanitizedReview[] = []
  for (let part = 0; part < total; part += 1) {
    const body = bodies[part]
    const prefix = part === 0 ? '' : `${partHeader(headSha, part + 1, total)}\n\n`
    const marker = input.reviewId === undefined ? '' : `${idMarker(input.reviewId)}\n`
    reviews.push({
      event: 'COMMENT',
      commit_id: headSha,
      body: `${marker}${prefix}${body ?? 'Inline findings continued.'}`,
      comments: commentChunks[part] ?? [],
    })
  }
  return reviews
}
