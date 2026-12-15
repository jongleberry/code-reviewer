import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { withEffectiveBase, withReviewedBase } from './context-base.mts'
import { prepareIntent } from './prepare-intent.mts'
import { renderFollowUpContext } from './context-render.mts'
import { buildFollowUpContext } from './context.mts'
import { planAuthor } from './author-commits.mts'
import type { Effort } from './finding.mts'
import type { PillarSettings } from './pillars-settings.mts'
import { DEFAULT_PLAN_VALUES, type PlanValues } from './plan-settings.mts'
import { activeAuthorReview } from './mode.mts'
import { planReview, type PlanInput } from './plan.mts'
import type { PrepareIo } from './prepare-io.mts'
import { ruleSummary, stageRuleSources } from './rules/stage.mts'
import { summarizeStack } from './stack.mts'
import { descriptionRepositories, prepareIssues } from './links-issues.mts'
import { prepareDocs } from './docs-prepare.mts'
import { checkTreeHead, rethrowAfterHeadCheck } from './prepare-tree.mts'
import { prepareLinks } from './links-prepare.mts'
import { prepareCarried } from './carried-prepare.mts'
import { carriedSummary, pushFiles, pushSummary, type PrepareSummary } from './prepare-summary.mts'
import { prepareEarlier } from './earlier-prepare.mts'
import type { EarlierReview } from './earlier-file.mts'
import { clearPrepared } from './prepare-clear.mts'
import { prepareStack } from './stack-prepare.mts'
import { prepareSince } from './since-prepare.mts'
import { writeDiff, type Write } from './write-diff.mts'
import { historyHits, reviewableLines } from './triggers.mts'

export type PrepareOptions = {
  out: string
  requested?: Effort
  /** A checkout with history at the base, for the history trigger. */
  tree?: string
  /** A directory of local clones (dependency and consumer repositories). */
  clones?: string
  /** Built-in pillars to skip and extra pillars to run. */
  pillars?: PillarSettings
  /** Configured paths, authors and size threshold. */
  values?: PlanValues
  /** Finds this machine's whole, unposted review of an earlier head; its findings are carried forward when the checkout can classify the push since. */
  earlier?: (headSha: string, after?: string) => EarlierReview | undefined
  /** The base tip this machine's posted review of `headSha` used, from its run directory; a rewritten push is measured against it. */
  reviewedBase?: (headSha: string) => string | undefined
  /** `--force`: plan as if the description had not changed. */
  force?: boolean
}

/**
 * Gathers everything a review needs into `out` with no model calls: the numbered diff (whole and
 * per file), the follow-up digest, the diff since the last review, and the dispatch plan.
 */
export async function prepareReview(
  io: PrepareIo,
  options: PrepareOptions,
  write: Write = (path, text) => writeFileSync(path, text),
): Promise<PrepareSummary> {
  mkdirSync(options.out, { recursive: true })
  clearPrepared(options.out)
  const [headSha, patch, files, conversation, trusted, base] = await Promise.all([
    io.headSha(),
    io.diff(options.tree),
    io.files(options.tree),
    io.conversation(),
    io.trusted(),
    io.base(options.tree),
  ]).catch((error: unknown) => rethrowAfterHeadCheck(io, options.tree, error))
  const paths = files.map((file) => file.path)
  if (options.tree !== undefined) await checkTreeHead(io, options.tree, headSha)
  const context = withReviewedBase(
    withEffectiveBase(buildFollowUpContext(conversation, trusted), base, files),
    // `--force` reviews the head as before: a changed description does not make it a light follow-up.
    options.force === true ? undefined : options.reviewedBase,
  )
  const values = options.values ?? DEFAULT_PLAN_VALUES
  const written = writeDiff(options.out, 'diff', patch, write)
  const repositories = await descriptionRepositories(io, conversation.body)
  const linkedIssues = await prepareIssues(io, options.out, write, conversation, repositories)
  const intent = prepareIntent(options.out, conversation, context.intent.body, written)
  write(
    join(options.out, 'context.md'),
    renderFollowUpContext(context, linkedIssues.issues, intent),
  )
  write(join(options.out, 'context.json'), `${JSON.stringify(context, null, 2)}\n`)
  written.push('context.md', 'context.json', ...linkedIssues.written)
  const compared = await prepareSince(io, options, write, { context, headSha })
  const { since } = compared
  written.push(...compared.written)
  const docs = await prepareDocs(io, options.out, write, options.tree, paths)
  written.push(...docs.written)
  const { push, earlier } = await prepareEarlier(io, options.out, write, {
    ...(options.tree === undefined ? {} : { tree: options.tree }),
    context,
    headSha,
    earlier: options.earlier,
  })
  if (push !== undefined) written.push(...pushFiles(push))
  if (earlier !== undefined) written.push('earlier.json')
  const subjects =
    options.tree === undefined ? undefined : await io.history(options.tree, context.baseSha, paths)
  const history = subjects === undefined ? undefined : historyHits(subjects)
  const { stack, problem, open } = await prepareStack(io, options.out, write, options.tree)
  if (stack !== undefined) written.push('stack.json', ...stack.members.flatMap((m) => m.diff ?? []))
  const carried = await prepareCarried(io, options.out, write, {
    ...(options.tree === undefined ? {} : { tree: options.tree }),
    baseSha: context.baseSha,
    headSha,
    baseRef: conversation.baseRefName,
    ...(stack === undefined ? {} : { stack }),
    ...(open === undefined ? {} : { open }),
  })
  if (carried.file !== undefined) written.push('carried.json')
  const links = await prepareLinks(io, options.out, write, {
    ...(options.tree === undefined ? {} : { tree: options.tree }),
    baseSha: context.baseSha,
    headSha,
    body: conversation.body,
    repositories,
    headlines: conversation.commits.nodes.map((node) => node.commit.messageHeadline),
    ...(stack === undefined ? {} : { stack }),
  })
  written.push(...links.written)
  const author = await planAuthor(io, conversation.author, values.authors, headSha)
  const input: PlanInput = {
    paths,
    reviewableLines: reviewableLines(files, values.generatedPaths),
    context,
    ...author,
    ...(options.requested === undefined ? {} : { requested: options.requested }),
    ...(since === undefined ? {} : { since }),
    ...(push === undefined || push.kind === 'substantive'
      ? {}
      : { push: { kind: push.kind, resolvedPaths: push.resolvedPaths } }),
    ...(history === undefined ? {} : { history }),
    ...(options.pillars === undefined ? {} : { pillars: options.pillars }),
    values,
  }
  const planned = planReview(input)
  const problems = [
    ...(problem === undefined ? [] : [problem]),
    ...compared.problems,
    ...(push?.problems ?? []),
    ...carried.problems,
    ...links.problems,
    ...linkedIssues.problems,
    ...docs.problems,
    ...(io.localProblems?.() ?? []),
  ]
  const plan = stack === undefined ? planned : { ...planned, stack: summarizeStack(stack) }
  write(join(options.out, 'plan.json'), `${JSON.stringify(plan, null, 2)}\n`)
  const sources = await io.ruleSources({
    headSha,
    ...(options.clones === undefined ? {} : { clones: options.clones }),
    ...(options.tree === undefined ? {} : { tree: options.tree }),
    baseSha: context.baseSha,
  })
  const staged = await stageRuleSources(options.out, {
    changedPaths: paths,
    diff: patch,
    ...sources,
  })
  written.push('plan.json', 'rules/INDEX.md')
  return {
    headSha,
    ...(conversation.isCrossRepository
      ? { headRefName: `refs/pull/${io.self.number}/head` }
      : conversation.headRefName
        ? { headRefName: conversation.headRefName }
        : {}),
    descriptionHash: context.descriptionHash,
    ...(links.dependencyProblem ? { dependencyProblem: links.dependencyProblem } : {}),
    baseSha: context.baseSha,
    files: paths.length,
    lines: context.lines,
    mode: plan.mode,
    ...(values.sqlInCode &&
    plan.mode === 'light' &&
    plan.push === undefined &&
    (plan.sinceSha !== null ? !plan.upToDate : activeAuthorReview(input) !== 'light')
      ? {
          sqlReview: {
            generatedPaths: values.generatedPaths,
            highEffort(decision) {
              const full = planReview({ ...input, requested: 'high' })
              full.reasons.unshift(
                decision === 'unknown'
                  ? 'Select could not determine whether the change builds or alters SQL in code: high effort.'
                  : 'Select found that the change builds or alters SQL in code: high effort.',
              )
              return plan.stack === undefined ? full : { ...full, stack: plan.stack }
            },
          },
        }
      : {}),
    plan,
    ...(problems.length === 0 ? {} : { problems }),
    ...(push === undefined ? {} : { push: pushSummary(push) }),
    ...(carried.file === undefined ? {} : { carried: carriedSummary(carried.file) }),
    written,
    rules: ruleSummary(staged),
  }
}
