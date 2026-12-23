import type { OwnChangeResult, OwnChangeShas } from './own-change.mts'
import type { SinceDiff } from './since-diff.mts'
import { reviewableLines, sourceLines } from './triggers.mts'

/** The reads that compare two commits of a pull request. */
export type SinceReads = {
  /** What changed from `base` to `head`, from the clone at `tree` when it has both commits, else GitHub's compare API. */
  compare(
    base: string,
    head: string,
    generatedPaths?: readonly string[],
    tree?: string,
  ): Promise<SinceDiff>
  /** The patch from `base` to `head`: local git in `tree`, else the API; rejects when neither can (GitHub refuses a large diff). */
  compareDiff(base: string, head: string, tree?: string): Promise<string>
  /** How the pull request's own diff changed since the reviewed head after a rewrite, by local git in `tree`; never rejects. */
  ownChange(tree: string, shas: OwnChangeShas): Promise<OwnChangeResult>
}

export type SinceArgs = {
  tree: string | undefined
  generatedPaths?: readonly string[] | undefined
  shas: {
    reviewedSha: string
    /** The base tip the earlier review used; undefined when none is known. */
    reviewedBaseSha: string | undefined
    baseSha: string
    headSha: string
  }
}

/** `patch` is absent when the change since the review could not be read as one. */
export type SinceRead = { since: SinceDiff; patch?: string; problems: string[] }

/**
 * After a rewrite (the reviewed SHA is not an ancestor of the head), measures how the pull
 * request's own diff changed with local git. `since` is what the compare API said. Without a
 * checkout nothing is measured; a failure of local git is returned in `problems` and as
 * `unavailable`.
 */
async function readRewrite(
  io: Pick<SinceReads, 'ownChange'>,
  args: SinceArgs,
  since: SinceDiff,
): Promise<SinceRead> {
  const { tree, generatedPaths } = args
  if (tree === undefined) return { since, problems: [] }
  const { reviewedBaseSha, ...rest } = args.shas
  const result =
    reviewedBaseSha === undefined
      ? { problem: 'The base the earlier review used is not recorded on this machine.' }
      : await io.ownChange(tree, { ...rest, reviewedBaseSha })
  if ('problem' in result) {
    return {
      since: { ...since, rewritten: true, unavailable: result.problem },
      problems: [result.problem],
    }
  }
  const { files, patch } = result.change
  const renames = files.filter((file) => file.renamed).map((file) => file.path)
  // The thresholds and the changed-file filter must agree on renames.
  if (renames.length > 0) return { since: { ...since, rewritten: true, renames }, problems: [] }
  return {
    since: {
      status: since.status,
      rewritten: true,
      paths: files.map((file) => file.path),
      lines: reviewableLines(files, generatedPaths),
      sourceLines: sourceLines(files, generatedPaths),
    },
    patch,
    problems: [],
  }
}

/** What changed since the reviewed head, which is not the head, with its patch. */
export async function readSince(io: SinceReads, args: SinceArgs): Promise<SinceRead> {
  const { tree, generatedPaths, shas } = args
  const { reviewedSha, headSha } = shas
  const since = await io.compare(reviewedSha, headSha, generatedPaths, tree)
  if (since.status !== 'ahead') return readRewrite(io, args, since)
  try {
    return { since, patch: await io.compareDiff(reviewedSha, headSha, tree), problems: [] }
  } catch (error) {
    // Neither local git nor GitHub (which refuses a large diff) could produce the patch.
    const reason = error instanceof Error ? error.message : String(error)
    // A failed command's message is `Command failed: <argv>` then its stderr: name the stderr.
    const lines = reason.split('\n').filter((line) => line.trim() !== '')
    const unavailable =
      lines.find((line) => !line.startsWith('Command failed:')) ?? lines[0] ?? 'no reason given'
    return { since: { ...since, unavailable }, problems: [] }
  }
}
