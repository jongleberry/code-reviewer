import { isRecord } from '../review/finding.mts'
import { SHA_RE } from '../review/target.mts'

/** Facts a review system records for itself, as JSON; they are public in the page source. */
export type MarkerData = Record<string, unknown>

export type ReviewMarker = {
  /** The head commit that was reviewed. */
  sha: string
  /** The base commit then; `getDiff` needs it as `sinceBase` after a rebase. */
  baseSha?: string | undefined
  /** `readThrough` of the `getContext` the review was based on, so that what people wrote while it ran is new to the next one. */
  readThrough?: string | undefined
  /** The system's own word for the outcome. */
  verdict?: string | undefined
  data?: MarkerData | undefined
}

export type FindingMarker = {
  title?: string | undefined
  /** The system's own word for how much it matters. */
  severity?: string | undefined
  /** For a finding in the review body, which has no thread to say where it is. */
  path?: string | undefined
  line?: number | undefined
  data?: MarkerData | undefined
}

const NAME_RE = /^[a-z][a-z0-9-]{1,39}$/u

export function assertMarkerName(name: string): void {
  if (!NAME_RE.test(name)) {
    throw new Error('A marker name is 2 to 40 lowercase letters, digits and hyphens.')
  }
}

function comment(name: string, kind: string, value: object): string {
  assertMarkerName(name)
  // JSON escapes keep `-->` and `--!>` in a value from ending the comment.
  const json = JSON.stringify(value).replaceAll('>', '\\u003e').replaceAll('--', '-\\u002d')
  return `<!-- ${name}:${kind} ${json} -->`
}

/** The hidden comment that makes a review readable by `getLastReview`. Start the review body with it. */
export function reviewMarker(name: string, marker: ReviewMarker): string {
  return comment(name, 'review', marker)
}

/**
 * The hidden comment that describes a finding. Start an inline comment with it, or put it on its
 * own line in the review body before a finding that has no line in the diff.
 */
export function findingMarker(name: string, marker: FindingMarker): string {
  return comment(name, 'finding', marker)
}

function parse(json: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(json)
    return isRecord(value) ? value : undefined
  } catch {
    return undefined
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)
const data = (value: unknown) => (isRecord(value) ? value : null)

/** The review a body starts with a marker for. A marker further down may be quoted text, so it does not count. */
export function readReviewMarker(name: string, body: string) {
  const found = new RegExp(`^\\s*<!-- ${name}:review (.*?) -->`, 'u').exec(body)
  const value = found === null ? undefined : parse(found[1] as string)
  const sha = text(value?.['sha'])
  if (value === undefined || sha === null || !SHA_RE.test(sha)) return undefined
  const baseSha = text(value['baseSha'])
  const readThrough = text(value['readThrough'])
  return {
    sha,
    baseSha: baseSha !== null && SHA_RE.test(baseSha) ? baseSha : null,
    readThrough:
      readThrough !== null && Number.isFinite(Date.parse(readThrough)) ? readThrough : null,
    verdict: text(value['verdict']),
    data: data(value['data']),
  }
}

export type MarkedFinding = {
  title: string | null
  severity: string | null
  path: string | null
  line: number | null
  data: MarkerData | null
  /** What follows the marker, up to the next finding. */
  body: string
}

/** The findings marked in `body`, each marker at the start of a line. */
export function readFindingMarkers(name: string, body: string): MarkedFinding[] {
  const marks = [...body.matchAll(new RegExp(`^<!-- ${name}:finding (.*?) -->`, 'gmu'))]
  return marks.flatMap((mark, index) => {
    const value = parse(mark[1] as string)
    if (value === undefined) return []
    const line = value['line']
    return [
      {
        title: text(value['title']),
        severity: text(value['severity']),
        path: text(value['path']),
        line: typeof line === 'number' ? line : null,
        data: data(value['data']),
        body: body.slice(mark.index + mark[0].length, marks[index + 1]?.index).trim(),
      },
    ]
  })
}
