import type { Finding } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'
import { expectedFor } from './pillar-applies.mts'

const LINE_TOLERANCE = 10

function normalize(path: string): string {
  return path.replace(/^\.\//u, '').replace(/^\/+/u, '')
}

/** A finding matches when the path agrees and its line falls near the expected range. */
export function matches(
  expected: ExpectedFinding,
  finding: Finding,
  tolerance = LINE_TOLERANCE,
): boolean {
  if (expected.path === null) return true
  if (finding.path === undefined || normalize(finding.path) !== normalize(expected.path))
    return false
  if (expected.lines === null || finding.line === undefined) return true
  const [start, end] = expected.lines
  const low = (finding.startLine ?? finding.line) - tolerance
  const high = finding.line + tolerance
  return high >= start && low <= end
}

/** The findings of one pillar run credited to the case's expected claims for that pillar, one per claim. */
export function creditedFindings(
  item: EvalCase,
  pillar: Pillar,
  findings: readonly Finding[],
  assignment?: ReadonlyArray<number | null>,
): Finding[] {
  return creditedPairs(item, pillar, findings, assignment).map(({ at }) => findings[at] as Finding)
}

export function creditedPairs(
  item: EvalCase,
  pillar: Pillar,
  findings: readonly Finding[],
  assignment?: ReadonlyArray<number | null>,
): Array<{ target: ExpectedFinding; at: number }> {
  const used = new Set<number>()
  const pairs: Array<{ target: ExpectedFinding; at: number }> = []
  for (const [position, target] of expectedFor(item, pillar).entries()) {
    const at =
      assignment === undefined
        ? findings.findIndex((finding, index) => !used.has(index) && matches(target, finding))
        : (assignment[position] ?? -1)
    if (!Number.isInteger(at) || at < 0 || at >= findings.length || used.has(at)) continue
    used.add(at)
    pairs.push({ target, at })
  }
  return pairs
}
