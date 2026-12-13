import { runGit } from '../gh-cli/index.mts'
import { SHA_RE } from '../review/post.mts'
import { gitReader } from '../review/rules/reader.mts'
import type { ReviewDeps } from './deps.mts'

export async function headPaths(
  deps: Pick<ReviewDeps, 'findClone'>,
  repo: string,
  head: string,
  tree?: string,
): Promise<Set<string>> {
  if (!SHA_RE.test(head)) return new Set()
  try {
    const dir = tree ?? (await deps.findClone(undefined)(repo)) ?? '.'
    return new Set(await gitReader(dir, head, runGit).list())
  } catch {
    // Without the reviewed commit locally, only changed files can qualify.
    return new Set()
  }
}
