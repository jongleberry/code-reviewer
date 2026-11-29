import type { Exec } from '../benchmark/exec.mts'
import type { Finding } from '../finding.mts'

/** Lines of slack around a changed hunk, the context a reader needs to say a change made a line wrong. */
const MARGIN = 3

/** The new-side line ranges changed, by path. */
export type ChangedLines = Map<string, [number, number][]>

/** Reads a zero-context diff: the new-side ranges of every hunk, by path. A deleted file has none. */
export function parseChangedLines(diff: string): ChangedLines {
  const changed: ChangedLines = new Map()
  let ranges: [number, number][] | undefined
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).trim()
      ranges = path === '/dev/null' ? undefined : []
      if (ranges !== undefined) changed.set(path.replace(/^b\//, ''), ranges)
      continue
    }
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (hunk === null || ranges === undefined) continue
    const start = Number(hunk[1])
    const count = hunk[2] === undefined ? 1 : Number(hunk[2])
    // A pure deletion has a count of 0 and sits after `start`.
    ranges.push([start, start + Math.max(count, 1) - 1])
  }
  return changed
}

/** True when the finding sits on code the diff changed, or within the margin of it. A finding with no place is kept. */
export function touchesChange(finding: Finding, changed: ChangedLines): boolean {
  if (finding.path === undefined) return true
  const ranges = changed.get(finding.path)
  if (ranges === undefined) return false
  if (finding.line === undefined || finding.side === 'LEFT') return true
  const from = (finding.startLine ?? finding.line) - MARGIN
  const to = finding.line + MARGIN
  return ranges.some(([start, end]) => start <= to && end >= from)
}

/**
 * On a follow-up, a new finding below `high` must sit on code changed since the last reviewed
 * commit. A finding that confirms one the earlier review carried (a source at or past
 * `pillarCount`), or credits another reviewer's thread, is not new and stays.
 */
export function dropUnchanged<T extends { findings: Finding[]; sources: number[][] }>(
  output: T,
  changed: ChangedLines,
  pillarCount: number,
): { output: T; dropped: Finding[] } {
  const findings: Finding[] = []
  const sources: number[][] = []
  const dropped: Finding[] = []
  output.findings.forEach((finding, index) => {
    const own = output.sources[index] ?? []
    const carried = own.some((source) => source >= pillarCount) || finding.raisedBy !== undefined
    const severe = finding.severity === 'blocking' || finding.severity === 'high'
    if (carried || severe || touchesChange(finding, changed)) {
      findings.push(finding)
      sources.push(own)
    } else dropped.push(finding)
  })
  return { output: { ...output, findings, sources }, dropped }
}

/**
 * The lines changed from `sinceSha` to `headSha`, from local git. It fetches the commit when the
 * checkout lacks it. Undefined when git cannot say or the diff is empty, so the review goes on unfiltered.
 */
export async function changedSince(
  exec: Exec,
  tree: string,
  sinceSha: string,
  headSha: string,
): Promise<ChangedLines | undefined> {
  const diff = () =>
    exec('git', [
      '-C',
      tree,
      '-c',
      'core.quotepath=false',
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-renames',
      '-U0',
      sinceSha,
      headSha,
    ])
  try {
    const text = await diff().catch(async () => {
      await exec('git', ['-C', tree, 'fetch', '--quiet', 'origin', sinceSha])
      return diff()
    })
    const changed = parseChangedLines(text)
    return changed.size === 0 ? undefined : changed
  } catch {
    return undefined
  }
}

/**
 * The verifier's output as a follow-up keeps it: a new finding below high only on code changed
 * since the last review. The dropped ones are kept as `unchangedSinceLastReview`. A first review,
 * a run without a head, or a follow-up git cannot diff is returned as it is.
 */
export async function keepChangedCode<T extends { findings: Finding[]; sources: number[][] }>(
  output: T,
  at: {
    exec: Exec
    tree: string
    sinceSha: string | null
    headSha: string | undefined
    /** How many input findings the pillars raised; the ones after are the earlier review's own. */
    pillarCount: number
  },
): Promise<T & { unchangedSinceLastReview?: Finding[] }> {
  if (at.sinceSha === null || at.headSha === undefined) return output
  const changed = await changedSince(at.exec, at.tree, at.sinceSha, at.headSha)
  if (changed === undefined) return output
  const kept = dropUnchanged(output, changed, at.pillarCount)
  return kept.dropped.length === 0
    ? kept.output
    : { ...kept.output, unchangedSinceLastReview: kept.dropped }
}
