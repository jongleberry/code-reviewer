import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { Exec } from './exec.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'

/**
 * Where a snapshot keeps its Git directory: a sibling of the checkout, so no Git metadata sits
 * inside the checkout's read root and the Codex profile adds no deny entry for it (#706).
 */
export function treeGitDir(dir: string): string {
  return `${resolve(dir)}.git`
}

export type TreeCommits = { baseBranch: string; baseSha: string; headSha: string }

/**
 * Builds a git checkout of a pull request head that reads its history from the cache's objects
 * through `alternates`, with its Git directory beside the checkout (`treeGitDir`): HEAD is detached at the head, `origin/<base branch>` and `origin/HEAD`
 * point at the base, and no remote is configured, so nothing can be fetched into it.
 */
export async function buildTree(
  dir: string,
  repoDir: string,
  commits: TreeCommits,
  exec: Exec,
): Promise<void> {
  const git = treeGitDir(dir)
  rmSync(dir, { recursive: true, force: true })
  rmSync(git, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  await exec('git', ['-C', dir, 'init', '--quiet', `--separate-git-dir=${git}`])
  mkdirSync(join(git, 'objects', 'info'), { recursive: true })
  mkdirSync(join(git, 'info'), { recursive: true })
  writeFileSync(join(git, 'objects', 'info', 'alternates'), `${join(repoDir, 'objects')}\n`)
  // The context files are not part of the pull request, so `git status` stays clean.
  writeFileSync(join(git, 'info', 'exclude'), `${CONTEXT_DIR}/\n`)
  // `init --separate-git-dir` records no backlink, and the Codex profile accepts a separate Git
  // directory only when its `core.worktree` names the checkout.
  await exec('git', ['-C', dir, 'config', '--local', 'core.worktree', realpathSync(dir)])
  const baseRef = `refs/remotes/origin/${commits.baseBranch}`
  await exec('git', ['-C', dir, 'update-ref', baseRef, commits.baseSha])
  await exec('git', ['-C', dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', baseRef])
  await exec('git', ['-C', dir, 'checkout', '--quiet', '--detach', commits.headSha])
}
