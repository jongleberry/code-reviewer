import { readFileSync, writeFileSync } from 'node:fs'
import { configuredLearnings, type LearningsService } from '../learnings/client.mts'
import { resolveLearnings } from '../review/settings.mts'
import { join } from 'node:path'
import {
  createGhReviewIo,
  createGhLabelIo,
  createGhPrepareIo,
  trustsRepoConfig,
  type ReviewIo,
  type LabelIo,
  type PrepareIo,
  type PullTarget,
} from '../review/index.mts'
import { createGhAnswerIo, type AnswerIo } from '../review/answers-post.mts'
import { rememberTrusted, type SharedReads } from '../review/shared-reads.mts'
import type { ReviewFile } from '../review-payload/index.mts'
import type { Exec } from '../review/benchmark/exec.mts'
import { createTrackerIo } from '../tracker/io.mts'
import type { TrackerIo } from '../tracker/types.mts'
import { pluginRoot } from '../plugin-root.mts'
import { createPluginDeps } from './deps-plugins.mts'
import type { BuildInfo } from './stale-build.mts'
import type { Plugin, PluginInfo } from '../review/plugins.mts'
import { loadRepoConfigs, machineConfigDir, type RepoConfigs } from '../review/rules/config.mts'
import { cloneOf, createGuideReader, type GuideReader } from '../review/rules/evidence-guide.mts'
import {
  apiFileReader,
  readTargetConfig,
  type TargetConfig,
} from '../review/rules/target-config.mts'
import {
  createGhAuth,
  isTransientAppFailure,
  runGh,
  runGit,
  splitRepo,
  type GhAuth,
  type RunTextCommand,
} from '../gh-cli/index.mts'

export type ReviewDeps = {
  authMode(): GhAuth['mode']
  /** The App's own review login, or why it could not be looked up; empty under a `gh` login. */
  authIdentity(): Promise<{ source?: string; login?: string; loginError?: string }>
  /** Rejects with `AppNotInstalledError` when the App is configured but not installed for the scope. */
  checkInstallation(owner: string, repo?: string): Promise<void>
  /** The per-owner and per-repository settings read from the machine config directory. */
  configs(): RepoConfigs
  /** The `.code-reviewer` config file on `repo`'s default branch, read once via GitHub API. */
  targetConfig(repo: string): Promise<TargetConfig>
  /** The learnings service the machine config sets for `repo`; throws when its token is not set. */
  learnings(repo: string): LearningsService | undefined
  createIo(target: PullTarget): ReviewIo
  createLabelIo(target: PullTarget): LabelIo
  /** Labels as the local `gh` login, whatever the review auth is: the requester's, not the reviewer's. */
  createLoginLabelIo(target: PullTarget): LabelIo
  /** Replies in review threads, as the identity that posts the review. */
  createAnswerIo(target: PullTarget, paths?: ReadonlySet<string>): AnswerIo
  createPrepareIo(target: PullTarget): PrepareIo
  /** Reads evidence guides from clones under `clones`, else `CODE_REVIEWER_CLONE_ROOT`. */
  guideReader(clones: string | undefined): GuideReader
  /** A `gh` runner for an owner's repositories (queue search, thread resolution). */
  runner(owner: string, repo?: string): RunTextCommand
  readFile(path: string): string
  writeFile(path: string, text: string): void
  /** The local clone of `repo` under `clones`, else `CODE_REVIEWER_CLONE_ROOT`; undefined when there is none. */
  findClone(clones: string | undefined): (repo: string) => Promise<string | undefined>
  /** The machine-local tracker: its state directory, files and clock. */
  tracker(): TrackerIo
  /** The build this code runs from and the installed plugin build, for a stale-build hint. */
  buildInfo(): BuildInfo
  /** The Claude Code plugins enabled for this session's user and project. */
  listPlugins(): Promise<Plugin[]>
  /** The enabled plugins and where the user-scope ones are installed. */
  pluginInfo(): Promise<PluginInfo>
  /** Runs a binary (`claude`) and resolves its stdout. */
  exec: Exec
  /** Writes a review's progress text; its timings read the tracker's clock. */
  progress(text: string): void
  /** The directory holding the verifier and pillar prompts (`skills/review/references`). */
  references(): string
  runBench(args: string[]): Promise<number>
  runVerifierBench(args: string[]): Promise<number>
  runSelectionBench(args: string[]): Promise<number>
  runContextBench(args: string[]): Promise<number>
  runFocusBench(args: string[]): Promise<number>
}

/** Default dependencies; App or `gh` auth is chosen once, on first use. */
export function createDefaultDeps(
  getAuth: () => GhAuth = createGhAuth,
  env: Record<string, string | undefined> = process.env,
): ReviewDeps {
  let auth: GhAuth | undefined
  let loaded: RepoConfigs | undefined
  let refs: string | undefined
  const references = () => (refs ??= join(pluginRoot(), 'skills/review/references'))
  const configDir = machineConfigDir(env)
  const configs = () => (loaded ??= loadRepoConfigs(configDir, references()))
  const targets = new Map<string, Promise<TargetConfig>>()
  const targetConfig = (repo: string) => {
    const key = repo.toLowerCase()
    const cached = targets.get(key)
    if (cached !== undefined) return cached
    const read = readTargetConfig(
      async () => {
        const { owner, name } = splitRepo(repo)
        return apiFileReader(resolved().runner(owner, name), repo)()
      },
      repo,
      trustsRepoConfig(configs(), repo),
      references(),
    )
    targets.set(key, read)
    return read
  }
  const resolved = () => (auth ??= getAuth())
  const identity = () => resolved().identity()
  // The reviewer's identity and a pull request's author are looked up once; nobody found is retried.
  const authors = new Map<string, Promise<string | undefined>>()
  const files = new Map<string, Promise<ReviewFile[]>>()
  const trustedOnce = rememberTrusted(identity, () => resolved().mode === 'gh')
  const sharedFor = (target: PullTarget): SharedReads => ({
    authors,
    files,
    trustedAuthors: () => trustedOnce(forTarget(target)),
  })
  const forTarget = (target: PullTarget) => {
    const { owner, name } = splitRepo(target.repo)
    return resolved().runner(owner, name)
  }
  return {
    authMode: () => resolved().mode,
    checkInstallation: (owner, repo) => resolved().checkInstallation(owner, repo),
    authIdentity: async () => {
      const { source } = resolved()
      try {
        const login = await identity()
        return {
          ...(source === undefined ? {} : { source }),
          ...(login === undefined ? {} : { login }),
        }
      } catch (error) {
        if (isTransientAppFailure(error)) throw error // runtime failure, not config
        const reason = error instanceof Error ? error.message : String(error)
        return {
          loginError: `own identity lookup failed, so no review marker is trusted: ${reason}`,
        }
      }
    },
    configs,
    targetConfig,
    learnings: (repo) => configuredLearnings(resolveLearnings(configs(), repo).value, env),
    createIo: (target) => createGhReviewIo(target, forTarget(target), identity, sharedFor(target)),
    createLabelIo: (target) => createGhLabelIo(target, forTarget(target)),
    createLoginLabelIo: (target) => createGhLabelIo(target, runGh),
    createAnswerIo: (target, paths) => createGhAnswerIo(target, forTarget(target), paths),
    createPrepareIo: (target) =>
      createGhPrepareIo(
        target,
        forTarget(target),
        runGit,
        identity,
        env.CODE_REVIEWER_CLONE_ROOT,
        configDir,
        sharedFor(target),
        resolved().api,
      ),
    guideReader: (clones) =>
      createGuideReader({ clones: clones ?? env.CODE_REVIEWER_CLONE_ROOT, git: runGit }),
    runner: (owner, repo) => resolved().runner(owner, repo),
    readFile: (path) => readFileSync(path, 'utf8'),
    writeFile: (path, text) => writeFileSync(path, text),
    findClone: (clones) => async (repo) => {
      const root = clones ?? env.CODE_REVIEWER_CLONE_ROOT
      if (root === undefined) return undefined
      try {
        return await cloneOf(root, repo.toLowerCase(), runGit)
      } catch {
        return undefined
      }
    },
    tracker: () => createTrackerIo(env),
    ...createPluginDeps(env),
    exec: async (command, args, options) =>
      (await import('../review/benchmark/exec.mts')).defaultExec(command, args, options),
    progress: (text) => void process.stderr.write(text),
    references,
    runBench: async (args) => (await import('../review/benchmark/cli.mts')).runReviewBenchCli(args),
    runVerifierBench: async (args) =>
      (await import('../review/benchmark/verifier-cli.mts')).runReviewVerifierBenchCli(args),
    runSelectionBench: async (args) =>
      (await import('../review/benchmark/selection-cli.mts')).runReviewSelectionBenchCli(args),
    runContextBench: async (args) =>
      (await import('../review/benchmark/context-cli.mts')).runReviewContextBenchCli(args),
    runFocusBench: async (args) =>
      (await import('../review/benchmark/focus-cli.mts')).runReviewFocusBenchCli(args),
  }
}
