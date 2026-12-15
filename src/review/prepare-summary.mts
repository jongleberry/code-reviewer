import type { CarriedFile } from './carried-file.mts'
import type { ReviewPlan } from './plan.mts'
import type { PushFile } from './push-file.mts'
import type { RuleSummary } from './rules/stage.mts'

export type PushSummary = Pick<
  PushFile,
  'kind' | 'reason' | 'mergesTotal' | 'mergesCapped' | 'resolvedPaths'
> & { merges: number; resolved: number }

export function pushSummary(push: PushFile): PushSummary {
  const { kind, reason, mergesTotal, mergesCapped, resolvedPaths } = push
  const resolved = push.merges.filter((merge) => merge.resolution === 'resolved').length
  return {
    kind,
    reason,
    merges: push.merges.length,
    resolved,
    mergesTotal,
    mergesCapped,
    resolvedPaths,
  }
}

export function pushFiles(push: PushFile): string[] {
  return [
    'push.json',
    ...(push.merges.length === 0 ? [] : ['merges/INDEX.md']),
    ...(push.rangeDiff === undefined ? [] : [push.rangeDiff]),
    ...(push.incoming === undefined ? [] : [push.incoming]),
  ]
}

/** What `prepare` prints about carried commits and a dead base branch. */
export type CarriedSummary = {
  commits: number
  inRange: number
  files: number
  base: CarriedFile['base']
  baseMergedIn?: number
}

export function carriedSummary(file: CarriedFile): CarriedSummary {
  return {
    commits: file.commits.length,
    inRange: file.commitsInRange,
    files: file.filesTotal,
    base: file.base,
    ...(file.baseMergedIn === undefined ? {} : { baseMergedIn: file.baseMergedIn }),
  }
}

/** What `prepare` returns: the plan and the files it wrote for the pillars and the verifier. */
export type PrepareSummary = {
  headRefName?: string
  dependencyProblem?: string
  headSha: string
  /** Hash of the title and description this review read; the posted review records it. */
  descriptionHash?: string | undefined
  baseSha: string
  files: number
  lines: number
  mode: ReviewPlan['mode']
  plan: ReviewPlan
  /** Replan if select finds SQL or cannot decide. */
  sqlReview?: {
    generatedPaths: readonly string[]
    highEffort: (decision: 'high' | 'unknown') => ReviewPlan
  }
  /** Files written under `out`, for the pillars and the verifier. */
  written: string[]
  /** Non-fatal problems, such as open pull requests that could not be listed. */
  problems?: string[]
  /** The push since the last trusted review, when it was classified. */
  push?: PushSummary
  /** Commits already in the default branch or another pull request, and a dead base branch. */
  carried?: CarriedSummary
  rules: RuleSummary
}
