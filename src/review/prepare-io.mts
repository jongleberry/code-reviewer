import { createCommandRunner, type RunTextCommand } from '../gh-cli/index.mts'
import { fetchConversation, type PrConversation } from './context-query.mts'
import { apiFileReader, gitFileReader } from './rules/target-config.mts'
import { productionSources, type Sources } from './rules/sources.mts'
import { createGhReviewIo } from './github.mts'
import type { SharedReads } from './shared-reads.mts'
import { diffOr, errorText } from './diff-unavailable.mts'
import { localOrApiDiff, pullReads } from './local-diff.mts'
import type { CarriedInspection } from './carried-file.mts'
import { inspectCarried, type CarriedArgs } from './carried-inspect.mts'
import {
  lookupRepositories,
  lookupLinked,
  type LinkedLookup,
  type RepositoryLookup,
} from './links-query.mts'
import type { Ref } from './links-refs.mts'
import { inspectPush, type PushShas } from './push-inspect.mts'
import { ownChange, type OwnChangeResult, type OwnChangeShas } from './own-change.mts'
import type { PushInspection } from './push-types.mts'
import { fetchPullCommits, type PullCommits } from './pull-commits.mts'
import * as localGit from './prepare-git.mts'
import type { PullTarget } from './target.mts'
import type { ChangedFile } from './triggers.mts'
import { changedFile, compareRange } from './changed-file.mts'
import { localOrApiCompare } from './local-compare.mts'
import type { SinceDiff } from './since-diff.mts'
import { fetchDefaultBranch, fetchOpenPulls } from './stack-gh.mts'
import type { StackMember } from './stack.mts'
import type { TrustedAuthors } from './trust.mts'

/** The GitHub and git reads `prepareReview` needs, injectable for tests. */
export type PrepareIo = {
  /** The pull request under review. */
  readonly self: Ref
  headSha(): Promise<string>
  /** Logins whose `final-review` markers count. */
  trusted(): Promise<TrustedAuthors>
  /** The pull request diff: computed in `tree` when there is one, else asked of GitHub. */
  diff(tree?: string): Promise<string>
  /** The changed files with their changed line counts: from local git in `tree` when there is one, else from GitHub. */
  files(tree?: string): Promise<ChangedFile[]>
  /** The base branch's tip when it descends from the stale `baseRefOid`; else undefined. */
  base(tree?: string): Promise<string | undefined>
  conversation(): Promise<PrConversation>
  /** What changed from `base` to `head`, from the clone at `tree` when it has both commits, else GitHub's compare API. */
  compare(
    base: string,
    head: string,
    generatedPaths?: readonly string[],
    tree?: string,
  ): Promise<SinceDiff>
  /** The patch from `base` to `head`: local git in `tree`, else the API; rejects when neither can (GitHub refuses a large diff). */
  compareDiff(base: string, head: string, tree?: string): Promise<string>
  /** The open pull requests and the default branch, for stack detection. */
  stackInput(): Promise<{ pr: number; pulls: StackMember[]; defaultBranch: string }>
  /** The diff of a stack member against its own base tip `baseSha`: local git in `tree`, else the API. */
  memberDiff(member: StackMember, baseSha: string, tree?: string): Promise<string>
  /** What was pushed since the last trusted review, classified by local git in `tree`. */
  push(tree: string, shas: PushShas): Promise<PushInspection>
  /** How the pull request's own diff changed since the reviewed head after a rewrite, by local git in `tree`; never rejects. */
  ownChange(tree: string, shas: OwnChangeShas): Promise<OwnChangeResult>
  /** Which of the pull request's commits already exist elsewhere, by local git in `tree`; never rejects. */
  carried(tree: string, args: CarriedArgs): Promise<CarriedInspection>
  /** The pull request's commits as GitHub attributes them, bounded; rejects when GitHub fails. */
  pullCommits(): Promise<PullCommits>
  /** The merged pull request whose head branch is `ref`, if GitHub knows one. */
  mergedPull(ref: string): Promise<number | undefined>
  repositories(candidates: readonly string[]): Promise<RepositoryLookup>
  /** The state of pull requests and issues this one names, in one lookup; never rejects. */
  linked(refs: readonly Ref[]): Promise<LinkedLookup>
  /** The full messages of the pull request's own commits, from local history in `tree`. */
  commitMessages(tree: string, baseSha: string, headSha: string): Promise<string[]>
  /** The commit checked out at `tree`. */
  treeHead(tree: string): Promise<string>
  /** Read rules at the base, dependency versions at the head and linked code from clones. */
  ruleSources(args: {
    clones?: string
    tree?: string
    baseSha: string
    headSha: string
  }): Promise<Sources>
  /** Commit subjects touching `paths` in the year before `base`, from a local checkout. */
  history(tree: string, base: string, paths: readonly string[]): Promise<string[] | undefined>
  /** Why a local read gave way to GitHub's, once each; absent when the io has no checkout reads. */
  localProblems?(): string[]
  astGrep(args: string[]): Promise<string>
  /** Runs `git` with `args` in `tree`; resolves `''` when the search matched nothing (exit 1). */
  docGrep(tree: string, args: string[]): Promise<string>
  /** The merge base of two commits in `tree`: the old side of the pull request's diff. */
  mergeBase(tree: string, a: string, b: string): Promise<string>
  /** A file's text at `sha` in `tree`; undefined when it does not exist there. */
  fileAt(tree: string, sha: string, path: string): Promise<string | undefined>
}

export function createGhPrepareIo(
  target: PullTarget,
  run: RunTextCommand,
  git: RunTextCommand,
  identity: () => Promise<string | undefined>,
  cloneRoot: string | undefined,
  configDir: string,
  shared: SharedReads = {},
): PrepareIo {
  const io = createGhReviewIo(target, run, identity, shared)
  const compareUrl = (base: string, head: string) =>
    `repos/${target.repo}/compare/${base}...${head}`
  const local = pullReads(target, run, git)
  const problems = new Set<string>()
  const github = () => io.diff()
  return {
    self: { repo: target.repo, number: target.pr },
    headSha: () => io.headSha(),
    trusted: () => io.trustedAuthors(),
    diff: (tree) =>
      tree === undefined ? github() : diffOr(() => local.diff(tree), github, problems),
    localProblems: () => [...problems],
    async files(tree) {
      if (tree !== undefined) {
        try {
          return await local.files(tree)
        } catch (error) {
          // A checkout that cannot fetch or diff still gets GitHub's file list.
          problems.add(`the local file list failed, so GitHub's was used: ${errorText(error)}`)
        }
      }
      return (await io.listFiles()).map(changedFile)
    },
    async base(tree) {
      return tree === undefined ? undefined : local.base(tree).catch(() => undefined)
    },
    conversation: async () =>
      fetchConversation(target, run, { trusted: await io.trustedAuthors() }),
    compare: (base, head, generatedPaths, tree) =>
      localOrApiCompare(
        tree === undefined ? undefined : { git, tree, problems },
        { base, head },
        () => compareRange(run, compareUrl(base, head), generatedPaths),
        generatedPaths,
      ),
    async stackInput() {
      const [pulls, defaultBranch] = await Promise.all([
        fetchOpenPulls(run, target.repo),
        fetchDefaultBranch(run, target.repo),
      ])
      return { pr: target.pr, pulls, defaultBranch }
    },
    memberDiff: (member, baseSha, tree) =>
      localOrApiDiff(
        git,
        tree,
        [baseSha, member.headSha],
        () => run(['pr', 'diff', String(member.number), '-R', target.repo, '--color', 'never']),
        problems,
      ),
    compareDiff: (base, head, tree) =>
      localOrApiDiff(
        git,
        tree,
        [base, head],
        () => run(['api', compareUrl(base, head), '-H', 'Accept: application/vnd.github.diff']),
        problems,
      ),
    push: (tree, shas) => inspectPush(git, tree, shas),
    ownChange: (tree, shas) => ownChange(git, tree, shas),
    carried: (tree, args) => inspectCarried(git, tree, args),
    repositories: (candidates) => lookupRepositories(run, candidates),
    linked: (refs) => lookupLinked(run, target.repo, refs),
    pullCommits: () => fetchPullCommits(run, target.repo, target.pr),
    commitMessages: (tree, baseSha, headSha) =>
      localGit.commitMessagesIn(git, tree, baseSha, headSha),
    async mergedPull(ref) {
      const [owner] = target.repo.split('/') as [string]
      const out = await run([
        'api',
        `repos/${target.repo}/pulls?state=closed&head=${owner}:${encodeURIComponent(ref)}&per_page=10`,
        '-q',
        '[.[] | select(.merged_at != null) | .number] | first // empty',
      ])
      const number = Number(out.trim())
      return Number.isInteger(number) && number > 0 ? number : undefined
    },
    async treeHead(tree) {
      return (await git(['-C', tree, 'rev-parse', 'HEAD'])).trim()
    },
    ruleSources: async ({ clones, tree, baseSha, headSha }) => ({
      readHead: (path) => localGit.headFile(git, run, target.repo, tree, headSha, path),
      ...(await productionSources({
        git,
        clones: clones ?? cloneRoot,
        tree,
        baseSha,
        repoId: target.repo,
        configDir,
        targetFile:
          tree === undefined
            ? apiFileReader(run, target.repo)
            : gitFileReader(tree, git, apiFileReader(run, target.repo)),
      })),
    }),
    history: (tree, base, paths) => localGit.commitSubjects(git, tree, base, paths),
    astGrep: createCommandRunner('ast-grep'),
    docGrep: (tree, args) => localGit.docGrep(git, tree, args),
    mergeBase: (tree, a, b) => localGit.mergeBaseIn(git, tree, a, b),
    fileAt: (tree, sha, path) => localGit.fileAt(git, tree, sha, path),
  }
}
