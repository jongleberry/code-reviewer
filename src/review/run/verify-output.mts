import type { StepRan } from '../../harness/runner.mts'
import type { HarnessResult } from '../../harness/types.mts'
import type { Answer } from '../answers.mts'
import { validateVerifierOutput } from '../benchmark/verifier-validate.mts'
import type { Usage } from '../benchmark/usage.mts'
import type { SplitSummary } from '../context/change-shape/split.mts'
import type { Restatable } from '../context/restatable.mts'
import type { LinkedCommit } from '../context/types.mts'
import { impliedDependencies, type Dependency } from '../dependency.mts'
import type { Impact } from '../impact.mts'
import { checkedRegressionPrevent } from './regression-prompt.mts'
import { checkedCredits } from './restate-prompt.mts'
import { checkedSplitProposal } from './split-prompt.mts'
import { droppedReasons } from './verify-dropped.mts'

export type ReviewVerifierOutput = ReturnType<typeof validateVerifierOutput> & {
  learningProposals?: unknown
  pullRequestSummary: string
  /** Reasons the verifier gave for input findings it dropped, by input index. */
  dropped: Map<number, string>
  /** Threads of earlier findings the verifier judged fixed; only ids the context listed. */
  fixedThreadIds: string[]
  /** Dependencies the change implies that `prepare` could not read; informational. */
  dependencies: Dependency[]
  /** One line on the rule or test that would have caught the regression; only when asked for. */
  regressionPrevent?: string
  /** One or two sentences proposing a split; only when asked for. Never changes the verdict. */
  splitProposal?: string
  /** The change's kind, when the run asked for it. */
  impact?: Impact
  /** Answers to other reviewers' threads that passed every guard, and why each other one did not. */
  answers?: Answer[]
  answerWarnings?: string[]
  skills: string[]
  usage: Usage
  ran?: StepRan
}

/** Reads the verifier's answer; extras the model got wrong are ignored, not fatal. */
export function parseReviewVerifier(
  run: HarnessResult,
  inputCount: number,
  threads: readonly string[] = [],
  restate: readonly Restatable[] = [],
  regression: readonly LinkedCommit[] = [],
  split?: SplitSummary,
): ReviewVerifierOutput {
  const { structured, skills, usage } = run
  const base = validateVerifierOutput(structured, inputCount)
  const extra = structured as {
    pullRequestSummary?: unknown
    dropped?: unknown
    fixedThreadIds?: unknown
    dependencies?: unknown
    regressionPrevent?: unknown
    splitProposal?: unknown
  }
  const dropped = droppedReasons(extra.dropped, inputCount)
  const summary =
    typeof extra.pullRequestSummary === 'string' ? extra.pullRequestSummary.trim() : ''
  // The ids come from a model that read untrusted text, so only listed threads pass.
  const claimed = new Set(Array.isArray(extra.fixedThreadIds) ? extra.fixedThreadIds : [])
  const fixedThreadIds = threads.filter((id) => claimed.has(id))
  const dependencies = impliedDependencies(extra.dependencies)
  const regressionPrevent = checkedRegressionPrevent(extra.regressionPrevent, regression)
  const splitProposal = checkedSplitProposal(extra.splitProposal, split)
  return {
    ...base,
    findings: checkedCredits(base.findings, restate),
    pullRequestSummary: summary,
    dropped,
    fixedThreadIds,
    dependencies,
    ...(regressionPrevent === undefined ? {} : { regressionPrevent }),
    ...(splitProposal === undefined ? {} : { splitProposal }),
    skills,
    usage,
  }
}
