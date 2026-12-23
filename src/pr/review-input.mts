import { isRecord } from '../review/finding.mts'
import type { ReviewEvent, ReviewSide } from '../review-payload/index.mts'
import { assertSha } from './config.mts'
import type { FindingMarker, ReviewMarker } from './markers.mts'

export type NewFinding = FindingMarker & {
  /** What GitHub shows, as Markdown: put the title and severity in it if people should see them. */
  body: string
  /** The first line of a range that ends at `line`. */
  startLine?: number | undefined
  /** `RIGHT` is the head, `LEFT` the base for a deleted line. Default `RIGHT`. */
  side?: ReviewSide | undefined
}

export type NewReview = ReviewMarker & {
  body: string
  /** Default `COMMENT`, which neither approves nor blocks. */
  event?: ReviewEvent | undefined
  findings?: readonly NewFinding[] | undefined
}

const EVENTS: readonly unknown[] = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES', undefined]
const SIDES: readonly unknown[] = ['LEFT', 'RIGHT', undefined]

const isText = (value: unknown) => typeof value === 'string'
const isLine = (value: unknown) => Number.isInteger(value) && (value as number) > 0
const REVIEW_FIELDS = {
  sha: isText,
  body: isText,
  baseSha: isText,
  readThrough: isText,
  postId: isText,
  verdict: isText,
  data: isRecord,
  event: (value: unknown) => EVENTS.includes(value),
  findings: Array.isArray,
}
const FINDING_FIELDS = {
  body: (value: unknown) => isText(value) && (value as string).trim() !== '',
  title: isText,
  severity: isText,
  path: isText,
  line: isLine,
  startLine: isLine,
  side: (value: unknown) => SIDES.includes(value),
  data: isRecord,
}

function check(
  where: string,
  value: unknown,
  fields: Record<string, (value: unknown) => boolean>,
  required: readonly string[],
): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${where} must be an object.`)
  for (const [name, found] of Object.entries(value)) {
    const valid = Object.hasOwn(fields, name) ? fields[name] : undefined
    if (valid === undefined) throw new Error(`${where} has an unknown field \`${name}\`.`)
    if (found !== undefined && !valid(found)) throw new Error(`${where}.${name} is not valid.`)
  }
  const missing = required.find((name) => value[name] === undefined)
  if (missing !== undefined) throw new Error(`${where}.${missing} is required.`)
}

/** Checks a review that may come from a file or a model. Nothing is dropped or guessed. */
export function assertReview(value: unknown): asserts value is NewReview {
  check('review', value, REVIEW_FIELDS, ['sha', 'body'])
  assertSha('review.sha', value['sha'] as string)
  if (value['baseSha'] !== undefined) assertSha('review.baseSha', value['baseSha'] as string)
  const findings = (value['findings'] ?? []) as unknown[]
  for (const [index, finding] of findings.entries()) {
    const where = `review.findings[${index}]`
    check(where, finding, FINDING_FIELDS, ['body'])
    const { path, line, startLine } = finding as NewFinding
    if (line !== undefined && path === undefined) throw new Error(`${where}.line needs a path.`)
    if (startLine !== undefined && (line === undefined || startLine > line)) {
      throw new Error(`${where}.startLine must not be after its line.`)
    }
  }
}
