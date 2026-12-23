import { numberDiff } from '../review/numbered-diff.mts'
import { pullRange } from '../review/local-diff.mts'
import { ownChange } from '../review/own-change.mts'
import { comparisonReads } from '../review/prepare-compare.mts'
import { sinceSourceLines, type SinceDiff } from '../review/since-diff.mts'
import { readSince } from '../review/since-read.mts'
import { assertSha, resolvePull, type PullConfig } from './config.mts'

export type DiffOptions = {
  /** Return only what changed since this commit. */
  since?: string | undefined
  /** The base commit when `since` was the head. A diff across a rebase needs it, and a checkout. */
  sinceBase?: string | undefined
  /** Start every patch line with its base and head line numbers; see `NUMBERED_DIFF_LEGEND`. */
  numbered?: boolean | undefined
}

export type PullDiff = {
  repo: string
  pr: number
  headSha: string
  baseSha: string
  /** The commit the diff starts from; null for the whole pull request. */
  since: string | null
  /**
   * - `full`: the whole pull request.
   * - `unchanged`: the head is `since`; the patch is empty.
   * - `ahead`: the commits after `since`.
   * - `rewritten`: history was rewritten; the patch is how the pull request's own change differs,
   *   without what came in from the base.
   * - `unavailable`: no patch since that commit could be made; see `reason`, and read the full diff.
   */
  kind: 'full' | 'unchanged' | 'ahead' | 'rewritten' | 'unavailable'
  /** Null only when `kind` is `unavailable`. */
  patch: string | null
  /** The changed files. Empty when `kind` is `unavailable`. */
  paths: string[]
  /** Changed lines outside generated files. */
  lines: number
  /** `lines` without tests and docs. */
  sourceLines: number
  /** GitHub cut the file list at its cap, so `paths` and the counts are short. */
  truncated: boolean
  /** Why `kind` is `unavailable`. */
  reason?: string
  /** Local git failures that GitHub's API stood in for. */
  problems: string[]
}

function unavailableReason(since: SinceDiff, sinceBase: string | undefined): string {
  if (since.status === 'missing') return 'That commit could not be compared with the head.'
  if (since.rewritten && sinceBase === undefined) {
    return 'History was rewritten, and comparing across that needs `sinceBase`.'
  }
  if (since.unavailable !== undefined) return since.unavailable
  if (since.renames !== undefined) {
    return `The rewritten pull request renames files (${since.renames.join(', ')}).`
  }
  return 'History was rewritten, and comparing across that needs a checkout.'
}

/**
 * The diff of a pull request, whole or since an earlier commit such as the last reviewed one. The
 * returned SHAs are the ones that were compared, even when the pull request moves meanwhile. The
 * left side of a `rewritten` patch is no commit: it is the change as of `since`, moved to the new
 * base, so only the right side's line numbers can be looked up, at `headSha`.
 */
export async function getDiff(config: PullConfig, options: DiffOptions = {}): Promise<PullDiff> {
  const { target, tree, gh, git } = resolvePull(config)
  const { since, sinceBase, numbered } = options
  if (since !== undefined) assertSha('since', since)
  if (sinceBase !== undefined) assertSha('sinceBase', sinceBase)
  const { generatedPaths } = config
  const { baseSha, headSha } = await pullRange(target, gh, git, tree)
  const local = new Set<string>()
  const reads = comparisonReads(target.repo, gh, git, local)
  const common = { ...target, headSha, baseSha, since: since ?? null }
  const none = { patch: '', paths: [], lines: 0, sourceLines: 0, truncated: false }

  const found = (kind: PullDiff['kind'], patch: string, read: SinceDiff) => ({
    ...common,
    kind,
    patch: numbered === true ? numberDiff(patch) : patch,
    paths: read.paths,
    lines: read.lines,
    sourceLines: sinceSourceLines(read),
    truncated: read.truncated === true,
    problems: [...local],
  })

  if (since === undefined) {
    // The patch first: with a checkout it fetches both commits, which the file list then reads.
    const patch = await reads.compareDiff(baseSha, headSha, tree)
    const files = await reads.compare(baseSha, headSha, generatedPaths, tree)
    if (files.status === 'missing') throw new Error('GitHub could not list the changed files.')
    return found('full', patch, files)
  }
  if (since === headSha) return { ...common, ...none, kind: 'unchanged', problems: [] }
  if (tree !== undefined) {
    // The file list is read first and does not fetch. A commit that was force-pushed away may be gone.
    for (const sha of [headSha, since]) {
      await git(['-C', tree, 'fetch', '--quiet', 'origin', sha]).catch(() => undefined)
    }
  }
  const read = await readSince(
    { ...reads, ownChange: (at, shas) => ownChange(git, at, shas) },
    {
      tree,
      generatedPaths,
      shas: { reviewedSha: since, reviewedBaseSha: sinceBase, baseSha, headSha },
    },
  )
  if (read.patch === undefined) {
    const reason = unavailableReason(read.since, sinceBase)
    return { ...common, ...none, kind: 'unavailable', patch: null, reason, problems: [...local] }
  }
  return found(read.since.rewritten ? 'rewritten' : 'ahead', read.patch, read.since)
}
