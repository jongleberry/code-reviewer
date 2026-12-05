import { join } from 'node:path'

import { resolveModelPlan } from '../models.mts'
import { applyApprovalCheck, type ApprovalCheck } from '../run/approval-check.mts'
import { approvalCheckInput } from '../run/approval-check-prompt.mts'
import type { PillarResult } from '../run/types.mts'
import type { ReviewVerifierOutput } from '../run/verify.mts'
import type { ApprovalCheckCase } from './approval-check-case.mts'
import type { Exec } from './exec.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'

/** What one attempt needs: the staged snapshot, the references to read `refute.md` from, and the model. */
export type ApprovalRun = {
  /** The snapshot tree the check reads, as in a live review (a checkout of the head). */
  dir: string
  /** The references directory: `refute.md` and the files it points at. */
  references: string
  /** The snapshot holds `.review/rules/INDEX.md`, as a live run directory does after `prepare`. */
  hasRules: boolean
  model: string
  settings?: object
}

const NO_USAGE = {
  costUsd: null,
  turns: null,
  durationMs: null,
  inputTokens: null,
  outputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  byModel: {},
}

/** The verifier's output for the review the case starts from: what the check is shown to refute. */
function startingReview(start: ApprovalCheckCase): ReviewVerifierOutput {
  return {
    pullRequestSummary: start.pullRequestSummary,
    summary: start.summary,
    findings: start.findings,
    questions: [],
    sources: [],
    dropped: new Map(start.dropped.map(({ reason }, index) => [index, reason])),
    fixedThreadIds: [],
    dependencies: [],
    skills: [],
    usage: NO_USAGE,
  }
}

/** The pillars the case says ran, each shown with no findings of its own (the review lists them). */
const pillarResults = (start: ApprovalCheckCase): PillarResult[] =>
  start.ran.map((pillar) => ({
    pillar,
    model: '',
    skills: [],
    findings: [],
    usage: null,
    failedAttempts: [],
  }))

/**
 * Points the run directory the prompt names at the snapshot's context files: the snapshot writes
 * `files.md` and `pr.md`, and a live review's run directory calls them `diff/INDEX.md` and `context.md`.
 */
export function stageRunFiles(
  dir: string,
  files: { readFile(path: string): string; writeFile(path: string, text: string): void },
): string {
  const out = join(dir, CONTEXT_DIR)
  files.writeFile(join(out, 'diff', 'INDEX.md'), files.readFile(join(out, 'files.md')))
  files.writeFile(join(out, 'context.md'), files.readFile(join(out, 'pr.md')))
  return out
}

/**
 * One attempt of the real approval check, as `review` runs it, on a review that would Approve.
 * The check is `applyApprovalCheck` and its prompt `approvalCheckInput`, so what the model sees is
 * what a live review sends, apart from the run directory's rule and upgrade files.
 */
export async function runApprovalCheck(
  start: ApprovalCheckCase,
  run: ApprovalRun,
  exec: Exec,
): Promise<ApprovalCheck> {
  const out = join(run.dir, CONTEXT_DIR)
  const { check } = await applyApprovalCheck({
    enabled: true,
    mode: 'full',
    model: 'sonnet',
    tree: run.dir,
    exec,
    models: {
      plan: resolveModelPlan(undefined, {
        approvalCheck: [{ harness: 'claude', model: run.model }],
      }),
    },
    ...(run.settings === undefined ? {} : { settings: run.settings }),
    input: approvalCheckInput(
      run.references,
      { out, sinceSha: null, hasRules: run.hasRules },
      startingReview(start),
      pillarResults(start),
      start.dropped.map(({ finding }) => finding),
      start.skipped,
    ),
  })
  if (check === undefined)
    throw new Error(
      'The case review would not Approve (a finding above medium), so the check did not run.',
    )
  return check
}
