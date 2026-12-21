import { resolve } from 'node:path'

import { HeadMovedError } from '../review/head-moved.mts'
import { postFinalReview } from '../review/post.mts'
import { rerenderReport } from '../review/run/report-file.mts'
import { runReview, type ReviewResult } from '../review/run/review.mts'
import { parseModelOverrides } from '../review/model-overrides.mts'
import { resolveAnalysis } from '../review/analysis-settings.mts'
import { resolveLimits } from '../review/limits-settings.mts'
import { resolveCompletion } from '../review/completion-settings.mts'
import { resolveCoverage } from '../review/coverage-settings.mts'
import { resolveFollowUps } from '../review/follow-ups-settings.mts'
import { resolvePlanValues } from '../review/plan-settings.mts'
import { readFocusFile } from '../run/focus-file.mts'
import { requireValidConfig } from './config-check.mts'
import { requireReviewModels } from '../review/models-settings.mts'
import { requirePillars } from '../review/pillars-settings.mts'
import { resolveTargets } from '../review/targets-settings.mts'
import { stepWatchFor } from './step-watch-for.mts'
import { PILLAR_STAGGER_MS } from '../review/run/pillars.mts'
import { recordReview, recordStoppedReview } from '../tracker/record.mts'
import {
  resolveAnswers,
  resolveReferences,
  resolveRulePlugins,
  type PullTarget,
} from '../review/index.mts'
import { decline } from './rebase-decline.mts'
import { abortCommand, claimCommand, prepareCommand, skipCommand } from './command-loop.mts'
import type { LoopValues } from './loop-values.mts'
import type { ReviewDeps } from './deps.mts'

function jobs(value: string | undefined, fallback: number): number {
  const count = Number(value ?? String(fallback))
  if (!Number.isInteger(count) || count < 1) throw new Error('--jobs must be a positive integer.')
  return count
}

/** `code-reviewer review`: a whole headless review that stops before posting. */
export async function reviewCommand(
  values: LoopValues & {
    jobs?: string | undefined
    model?: string[] | undefined
    'max-cost'?: string | undefined
    quiet?: boolean | undefined
    /** Review without claiming: no label, check run, skip review or tracker row; nothing is posted. */
    'no-claim'?: boolean | undefined
    /** A file of points to check, one per line; `run` reads it first and passes `focusPoints`. */
    focus?: string | undefined
    focusPoints?: readonly string[] | undefined
    /** Leave a skip for run to hold, without recording the head as reviewed. */
    holdSkip?: boolean
    /** Internal to `run`: a head that moved during the review keeps the claim, for a follow-up. */
    keepClaimOnMove?: boolean | undefined
  },
  target: PullTarget,
  deps: ReviewDeps,
): Promise<ReviewResult> {
  if (values.out === undefined || values.tree === undefined) {
    throw new Error('review needs --out and --tree.')
  }
  // The diff indexes embed these paths, so a relative path would break once a run changes directory.
  const overrides = parseModelOverrides(values.model ?? [])
  const focus =
    values.focusPoints ?? (values.focus === undefined ? undefined : readFocusFile(values.focus))
  const out = resolve(values.out)
  const tree = resolve(values.tree)
  const resolved = {
    ...values,
    out,
    tree,
    ...(values.clones === undefined ? {} : { clones: resolve(values.clones) }),
  }
  const targetOf = () => target
  // Before any claim or model step: a configuration problem stops the review, as it stops `run`.
  const own = (await requireValidConfig(deps, target.repo)).config
  const { models, sources } = requireReviewModels(deps.configs(), target.repo, own, overrides)
  const references = deps.references()
  const webReferences = resolveReferences(deps.configs(), target.repo, own).sources
  const pillars = requirePillars(deps.configs(), target.repo, own)
  const targets = resolveTargets(deps.configs(), target.repo, own, references)
  const limits = resolveLimits(deps.configs(), target.repo)
  const coverage = resolveCoverage(deps.configs(), target.repo)
  const completion = resolveCompletion(deps.configs(), target.repo)
  const { generatedPaths } = resolvePlanValues(deps.configs(), target.repo, own)
  const followUps = resolveFollowUps(deps.configs(), target.repo)
  const learnings = deps.learnings(target.repo)
  const tracker = deps.tracker()
  const startedAt = tracker.now().toISOString()
  // The label swap, check runs and skip review are the review's only GitHub writes besides `post`.
  const noClaim = values['no-claim'] === true
  const running = runReview(
    {
      claim: noClaim
        ? async () => ({ claimed: true })
        : () =>
            claimCommand(
              { ...resolved, retry: { ...values.retry, focusPoints: focus } },
              targetOf,
              deps,
            ),
      keepClaimOnMove: values.keepClaimOnMove === true,
      prepare: () => prepareCommand(resolved, targetOf, deps),
      declineDependency: noClaim
        ? async (reason) => ({ claimed: false, reason })
        : (problem, headSha) => decline(deps, target, headSha, { reason: 'dependency', problem }),
      skip: noClaim
        ? async () => undefined
        : (reason, headSha) => skipCommand({ ...resolved, reason }, targetOf, deps, headSha),
      ...(values.holdSkip && {
        checkHeldSkip: async (headSha: string) => {
          const live = await deps.createIo(target).headSha()
          if (live !== headSha) throw new HeadMovedError(live, headSha)
        },
      }),
      abort: noClaim
        ? async () => undefined
        : (reason) => abortCommand({ ...resolved, requeue: false, reason }, targetOf, deps),
      preview: (input, headSha) =>
        postFinalReview(deps.createIo(target), input, headSha, { dryRun: true }),
      plugins: () => deps.pluginInfo(),
      // The reviewed repository's own file adds a source only when the machine config trusts it.
      evidence: async () => ({
        sources,
        readGuide: deps.guideReader(resolved.clones),
      }),
      // Machine config only, even for a trusted repository file: it grants shell commands.
      analysis: async () => ({
        tools: resolveAnalysis(deps.configs(), target.repo).tools,
        readGuide: deps.guideReader(resolved.clones),
      }),
      // Trusted-only for the same reason: a fetch can carry the run's private code out.
      webReferences,
      // Machine config only, and off until set: it replies in other reviewers' threads.
      answers: resolveAnswers(deps.configs(), target.repo).enabled,
      // Machine config only, and off until set: it sends the changed paths to the learnings service.
      ...(learnings === undefined ? {} : { learnings }),
      // Machine config only, and on until switched off: it spends money on files no pillar opened.
      coverage: {
        enabled: coverage.enabled,
        maxSubagents: coverage.maxSubagents,
        generatedPaths,
      },
      // Machine config only, and on until set to 0: it spends money finishing what a cut-off pillar missed.
      completion: { maxSubagents: completion.maxSubagents, generatedPaths },
      // Machine config only, and one round by default: it spends money on the verifier's open questions.
      followUps: { rounds: followUps.rounds },
      // Trusted-only: an enabled plugin loads its hooks too; it must already be installed.
      rulePlugins: resolveRulePlugins(deps.configs(), target.repo, own).names,
      // Machine or repository config; a repository may switch off or add pillars of its own.
      pillars,
      staggerMs: PILLAR_STAGGER_MS,
      // Machine or repository config; a repository may switch off built-in targeted checks.
      targets: { disabled: targets.disabled },
      // Machine config, then --model: a repository cannot choose which model reads its code.
      models: {
        plan: models.plan,
        limits: {
          runTimeoutMs: limits.runTimeoutSeconds * 1000,
          ...(limits.stallTimeoutSeconds === undefined
            ? {}
            : { stallTimeoutMs: limits.stallTimeoutSeconds * 1000 }),
          ...(limits.codexFullStallTimeoutSeconds === undefined
            ? {}
            : { codexFullStallTimeoutMs: limits.codexFullStallTimeoutSeconds * 1000 }),
          codexCommandIdleMs: limits.codexCommandIdleSeconds * 1000,
          selectTimeoutMs: limits.selectTimeoutSeconds * 1000,
          contextDeadlineMs: limits.contextDeadlineSeconds * 1000,
        },
        watch: stepWatchFor(values, limits, deps),
      },
      stateDir: tracker.dir,
      exec: deps.exec,
      references,
    },
    {
      repo: target.repo,
      pr: target.pr,
      out,
      tree,
      jobs: jobs(values.jobs, limits.pillarJobs),
      ...(focus === undefined ? {} : { focus }),
    },
  )
  const result = await running.catch((error: unknown) => {
    // Never masks the review's own error; the tracker's problem has nowhere to go on this path.
    if (!noClaim) recordStoppedReview(tracker, { ...target, out })
    throw error
  })
  // A tracker row would make a later loop run read the head as reviewed.
  if (noClaim || result.summary.heldSkipReason !== undefined) return result
  const tracked = recordReview(tracker, { ...target, out, startedAt, ...result })
  return { ...result, summary: { ...result.summary, ...tracked } }
}

/** `code-reviewer report`: renders `report.md` again from `report.json`. */
export function reportCommand(values: { out?: string | undefined }): { report: string } {
  if (values.out === undefined) throw new Error('report needs --out.')
  return { report: rerenderReport(resolve(values.out)) }
}
