import { join } from 'node:path'

import { patchPaths } from './incoming-index.mts'
import { numberDiff } from './numbered-diff.mts'
import type { PrepareIo } from './prepare-io.mts'
import { detectStack, type StackMember } from './stack.mts'
import { renderStackIndexes, type StackIndexInput } from './stack-indexes.mts'
import { writePatches, type Write } from './write-diff.mts'
import type { StackFile, StackFileMember } from './stack-file.mts'

/** Models read the patches through the index, so only an extreme diff is left out. */
const MAX_MEMBER_DIFF_BYTES = 20_000_000

/** The member whose head branch is `member`'s base: the walk only adds members that have one. */
const parentOf = (members: readonly StackMember[], member: StackMember) =>
  members.find((other) => other.headRef === member.baseRef) as StackMember

/** The repository's open pull requests and the one under review. */
export type OpenPulls = { pr: number; pulls: StackMember[] }

const firstLine = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] as string

/**
 * Detects the stack of the pull request and writes `stack.json` plus `stack/<number>.diff` for each
 * later member. Their indexes are bounded together, with the files this pull request's `patch`
 * changes listed first. A failure to list open pull requests is returned as a problem and leaves
 * the pull request flat, so it never fails the review.
 */
export async function prepareStack(
  io: PrepareIo,
  out: string,
  write: Write,
  tree?: string,
  patch = '',
): Promise<{ stack?: StackFile; problem?: string; open?: OpenPulls }> {
  let stack
  let open: OpenPulls
  try {
    const input = await io.stackInput()
    open = { pr: input.pr, pulls: input.pulls }
    stack = detectStack(input.pr, input.pulls, input.defaultBranch)
  } catch (error) {
    return {
      problem: `Open pull requests could not be listed, so the stack is unknown: ${firstLine(error)}`,
    }
  }
  if (stack === undefined) return { open }
  const later = stack.members.slice(stack.index + 1)
  const patches = await Promise.all(
    later.map((member) =>
      io.memberDiff(member, parentOf(stack.members, member).headSha, tree).then(
        (patch) => ({ patch }),
        (error: unknown) => ({ error: firstLine(error) }),
      ),
    ),
  )
  const members: StackFileMember[] = stack.members.slice(0, stack.index + 1)
  const indexes: StackIndexInput[] = []
  later.forEach((member, at) => {
    const read = patches[at] as { patch?: string; error?: string }
    if (read.patch === undefined) {
      members.push({ ...member, diffSkipped: `the diff could not be read: ${read.error}` })
      return
    }
    const bytes = Buffer.byteLength(read.patch)
    if (bytes > MAX_MEMBER_DIFF_BYTES) {
      members.push({ ...member, diffSkipped: `the diff is ${bytes} bytes, over the stack limit` })
      return
    }
    const dir = join('stack', String(member.number))
    const files = writePatches(join(out, dir), numberDiff(read.patch), write)
    indexes.push({ files, dir: join(out, dir) })
    members.push({ ...member, diff: join(dir, 'INDEX.md') })
  })
  renderStackIndexes(indexes, patchPaths(patch)).forEach((text, at) =>
    write(join(indexes[at]!.dir, 'INDEX.md'), text),
  )
  const file: StackFile = { ...stack, members }
  write(join(out, 'stack.json'), `${JSON.stringify(file, null, 2)}\n`)
  return { stack: file, open }
}
