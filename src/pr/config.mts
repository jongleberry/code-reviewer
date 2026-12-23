import { runGh, runGit } from '../gh-cli/exec.mts'
import type { RunTextCommand } from '../gh-cli/exec.mts'
import { assertPullTarget, SHA_RE, type PullTarget } from '../review/target.mts'

/** The pull request a call reads, and how it reads it. Everything but the target has a default. */
export type PullConfig = PullTarget & {
  /** A checkout of the repository. Local git has no size limit and can follow a rewritten history. */
  tree?: string | undefined
  /** Runs `gh` with an argument list and resolves its stdout. Default: the local `gh` login. */
  gh?: RunTextCommand | undefined
  /** Runs `git` with an argument list and resolves its stdout. */
  git?: RunTextCommand | undefined
  /** Globs of generated files, left out of the line counts beside lockfiles and build output. */
  generatedPaths?: readonly string[] | undefined
}

/** The target checked, with the default runners filled in. */
export function resolvePull(config: PullConfig) {
  const target = { repo: config.repo, pr: config.pr }
  assertPullTarget(target)
  return { target, tree: config.tree, gh: config.gh ?? runGh, git: config.git ?? runGit }
}

/** Refuses anything but a full SHA: the value becomes a git argument, where `--option` would be read as one. */
export function assertSha(name: string, sha: string): void {
  if (!SHA_RE.test(sha)) throw new Error(`${name} must be a full lowercase commit SHA.`)
}
