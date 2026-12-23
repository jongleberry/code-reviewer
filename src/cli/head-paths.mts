import { dirname, join } from 'node:path'

import { readJson } from '../tracker/json.mts'
import { runGit } from '../gh-cli/index.mts'
import { SHA_RE } from '../review/target.mts'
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

const pathFile = (input: string) => join(dirname(input), 'review-paths.json')

function repositoryPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  )
}

/** The checkout can disappear before a person releases this hold. */
export function savePaths(
  deps: ReviewDeps,
  input: string,
  headSha: string,
  paths: ReadonlySet<string>,
): void {
  deps
    .tracker()
    .write(
      pathFile(input),
      JSON.stringify({ headSha, paths: [...paths].filter(repositoryPath) }),
      0o600,
    )
}

export async function postPaths(
  deps: ReviewDeps,
  repo: string,
  head: string,
  input: string,
  clones?: string,
): Promise<Set<string>> {
  const saved = readJson((path) => deps.readFile(path), pathFile(input))
  if (saved.headSha === undefined) return headPaths(deps, repo, head, undefined, clones)
  // postFinalReview adds the current changed files even if the saved evidence is unusable.
  if (saved.headSha !== head || !Array.isArray(saved.paths) || !saved.paths.every(repositoryPath))
    return new Set()
  return new Set(saved.paths)
}
