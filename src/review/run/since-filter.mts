import type { Exec } from '../benchmark/exec.mts'
import type { Finding } from '../finding.mts'

/** Lines of slack around a changed hunk, the context a reader needs to say a change made a line wrong. */
const MARGIN = 3

/** The new-side line ranges changed, by path. */
export type ChangedLines = Map<string, [number, number][]>

/** Git's form of a path: C-quoted, with octal escapes for bytes, when it holds a quote, backslash or control byte. */
function unquotePath(raw: string): string {
  if (!raw.startsWith('"') || !raw.endsWith('"')) return raw
  const named: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 }
  const bytes: number[] = []
  const body = raw.slice(1, -1)
  for (let i = 0; i < body.length; i++) {
    const char = body[i] as string
    if (char !== '\\') {
      bytes.push(...Buffer.from(char))
      continue
    }
    const next = body.charAt(i + 1)
    const octal = /^[0-7]{3}/.exec(body.slice(i + 1))
    if (octal !== null) {
      bytes.push(Number.parseInt(octal[0], 8))
      i += 3
    } else {
      bytes.push(named[next] ?? next.charCodeAt(0))
      i += 1
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

/** The path a `--- ` or `+++ ` header names, without its `a/` or `b/` prefix; undefined for /dev/null. */
function headerPath(line: string): string | undefined {
  const path = unquotePath(line.slice(4).trim())
  return path === '/dev/null' ? undefined : path.replace(/^[ab]\//, '')
}

/**
 * Reads a zero-context diff: the new-side ranges of every hunk, by path. `--- ` and `+++ ` count as
 * headers only between `diff --git` and the first hunk, since a hunk's own `-- x` or `++ x` line
 * reads the same. A deleted file is listed with no ranges, so a LEFT finding on it stays.
 */
export function parseChangedLines(diff: string): ChangedLines {
  const changed: ChangedLines = new Map()
  let ranges: [number, number][] | undefined
  let inHeader = false
  let oldPath: string | undefined
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      inHeader = true
      ranges = undefined
      oldPath = undefined
      continue
    }
    if (inHeader && line.startsWith('--- ')) {
      oldPath = headerPath(line)
      continue
    }
    if (inHeader && line.startsWith('+++ ')) {
      const newPath = headerPath(line)
      const path = newPath ?? oldPath
      if (path !== undefined) changed.set(path, changed.get(path) ?? [])
      ranges = newPath === undefined ? undefined : changed.get(newPath)
      continue
    }
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (hunk === null) continue
    inHeader = false
    if (ranges === undefined) continue
    const start = Number(hunk[1])
    const count = hunk[2] === undefined ? 1 : Number(hunk[2])
    // A pure deletion has a count of 0 and sits after `start`.
    ranges.push([start, start + Math.max(count, 1) - 1])
  }
  return changed
}

/**
 * True when the finding sits on code the diff changed, or within the margin of it. A finding with
 * no path is kept; a file-level finding (no line) or a LEFT one is kept only on a changed file.
 */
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
    /**
     * After a rewrite, the zero-context diff of how the pull request's own diff changed (`prepare`
     * wrote it); `sinceSha..headSha` would also hold what the base changed.
     */
    ownChange?: string
  },
): Promise<T & { unchangedSinceLastReview?: Finding[] }> {
  if (at.sinceSha === null || at.headSha === undefined) return output
  const own = at.ownChange === undefined ? undefined : parseChangedLines(at.ownChange)
  const changed = own ?? (await changedSince(at.exec, at.tree, at.sinceSha, at.headSha))
  if (changed === undefined || changed.size === 0) return output
  const kept = dropUnchanged(output, changed, at.pillarCount)
  return kept.dropped.length === 0
    ? kept.output
    : { ...kept.output, unchangedSinceLastReview: kept.dropped }
}
