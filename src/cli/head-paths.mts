import { runGit } from '../gh-cli/index.mts'
import { SHA_RE } from '../review/post.mts'
import type { ReviewDeps } from './deps.mts'

export async function headPaths(
  deps: Pick<ReviewDeps, 'findClone'>,
  repo: string,
  head: string,
  tree?: string,
  clones?: string,
): Promise<Set<string>> {
  if (!SHA_RE.test(head)) return new Set()
  try {
    const dir = tree ?? (await deps.findClone(clones)(repo)) ?? '.'
    const names = await runGit(['-C', dir, 'ls-tree', '--full-tree', '-rz', '--name-only', head])
    return new Set(names.split('\0').filter(Boolean))
  } catch {
    // Without the reviewed commit locally, only changed files can qualify.
    return new Set()
  }
}
