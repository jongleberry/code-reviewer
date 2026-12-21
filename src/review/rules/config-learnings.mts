import { learningsProblems } from '../models-check.mts'
import type { RepoConfig } from './config.mts'

/** The learnings problems that need both an owner's and a repository's config: one sets `models`, the other `learnings`. */
export function crossLearningsProblems(
  byRepo: ReadonlyMap<string, RepoConfig>,
  byOwner: ReadonlyMap<string, RepoConfig>,
  groups: ReadonlyMap<string, readonly string[]>,
): string[] {
  const problems: string[] = []
  for (const [key, repo] of byRepo) {
    const owner = byOwner.get(key.split('/')[0] as string)
    const file = groups.get(key)?.[0] as string
    if (repo.models && !repo.learnings && owner?.learnings) {
      problems.push(...learningsProblems(repo.models, file))
    } else if (repo.learnings && !repo.models && owner?.models && !owner.learnings) {
      problems.push(...learningsProblems(owner.models, file))
    }
  }
  return problems
}
