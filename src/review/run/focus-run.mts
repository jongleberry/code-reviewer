import type { StepAnalysis, StepRequest } from '../../harness/runner.mts'
import { EFFORT } from '../../harness/types.mts'
import type { Exec } from '../benchmark/exec.mts'
import { addUsage, type Usage } from '../benchmark/usage.mts'
import { FOCUS_PILLAR, type FocusAnswer, type FocusPoint } from '../focus.mts'
import type { FocusCall } from './focus-kept.mts'
import type { StepModels } from '../models.mts'
import { attemptPillar } from './pillar-attempts.mts'
import { timeouts, unfinishedOf } from './coverage-merge.mts'
import { ruleSkillPrompt } from './stage-skills.mts'
import { pillarCapabilities } from './pillar-capabilities.mts'
import { parsePillarOutput, type PillarOutput } from './pillar-output.mts'
import { pillarSystem, type RunDir } from './pillar-prompt.mts'
import type { RunText } from './run-text.mts'
import { buildFocusFacts } from './focus-facts.mts'
import { renderFocusFacts } from './focus-facts-render.mts'
import { buildNamedPrFacts, namedPullRequests } from './focus-named-prs.mts'
import { renderNamedPrFacts } from './focus-named-render.mts'
import { buildFocusPrompt, checkedFocus, FOCUS_OUTPUT_SCHEMA, unchecked } from './focus-prompt.mts'
import { REVIEW_MAX_TURNS, RUN_TIMEOUT_MS, type PillarResult } from './types.mts'

export type FocusInput = {
  /** Requester points share one call; each selected target point gets a call of its own. */
  points: readonly FocusPoint[]
  tree: string
  run: RunDir
  baseSha?: string | undefined
  headSha?: string | undefined
  /** The number of the pull request under review; a point naming it names no other one. */
  pr?: number | undefined
  /** Pull request number to a pinned commit, used in place of the live `refs/pull/<n>/head`. */
  refs?: Readonly<Record<string, string>> | undefined
  mode: 'light' | 'full'
  contract: string
  /** The fixed sentences of the prompt, from the pillars directory's `_run.md`. */
  runText: RunText
  settings?: object
  /** `bench-focus --rules-dir`: plugin directories Claude loads for the step. */
  pluginDirs?: readonly string[]
  models?: StepModels | undefined
  analysis?: StepAnalysis | undefined
  contextFile?: string | undefined
  exec: Exec
}

/**
 * The step's result as a pillar named `focus`, and one answer for each point. `calls` says which
 * answers and which findings each call produced, so an answer is matched to its own call's finding.
 */
export type FocusRun = { result: PillarResult; answers: FocusAnswer[]; calls: FocusCall[] }

type CallRun = Pick<FocusRun, 'result' | 'answers'>

/**
 * Checks one group of points in one run, with the same context and tools as a pillar and one
 * retry. A call that fails twice is a failed pillar named `focus` and each of its points is
 * `not_checked`. The points go only into this prompt: they are never written under the run
 * directory the pillars read.
 */
async function runFocusCall(input: FocusInput, points: readonly FocusPoint[]): Promise<CallRun> {
  const changeFacts = renderFocusFacts(
    await buildFocusFacts({
      tree: input.tree,
      out: input.run.out,
      baseSha: input.baseSha,
      headSha: input.headSha,
      exec: input.exec,
    }),
  )
  const named = renderNamedPrFacts(
    await buildNamedPrFacts(namedPullRequests(points, input.pr), input),
  )
  const blocks = [...(changeFacts === undefined ? [] : [changeFacts]), ...named]
  const facts = blocks.length === 0 ? undefined : blocks.join('\n\n')
  const request: StepRequest = {
    ...ruleSkillPrompt(input.run.out),
    prompt: buildFocusPrompt(
      { text: input.runText, run: input.run, contextFile: input.contextFile, skills: [] },
      points,
      facts,
    ),
    system: pillarSystem(input.contract),
    label: 'Focus run',
    maxTurns: REVIEW_MAX_TURNS,
    schema: FOCUS_OUTPUT_SCHEMA,
    can: pillarCapabilities(FOCUS_PILLAR, true),
    cwd: input.tree,
    timeoutMs: RUN_TIMEOUT_MS,
    effort: EFFORT[input.mode],
    contextFile: input.contextFile,
    addDirs: [input.run.out],
    transcript: true,
    analysis: input.analysis,
    ...(input.settings === undefined ? {} : { settings: input.settings }),
    ...(input.pluginDirs === undefined ? {} : { pluginDirs: input.pluginDirs }),
  }
  const { result, parsed } = await attemptPillar({
    pillar: FOCUS_PILLAR,
    model: 'sonnet',
    step: { keys: ['focus', 'pillars'], fallback: 'medium' },
    request,
    models: input.models,
    exec: input.exec,
    parse: (run): PillarOutput & { answers: FocusAnswer[] } => ({
      ...parsePillarOutput(run, FOCUS_PILLAR),
      answers: checkedFocus((run.structured as { points?: unknown }).points, points),
    }),
  })
  if (parsed === undefined) {
    return { result, answers: unchecked(points, 'The step failed twice.') }
  }
  return { result, answers: parsed.answers }
}

/**
 * Checks every point. Requester points share one call. Each target point gets its own call,
 * because a target asked beside several other points comes back unexamined. The calls run
 * together; the step is listed as skipped only when every call failed.
 */
export async function runFocus(input: FocusInput): Promise<FocusRun> {
  const { points } = input
  const requester = points.flatMap((point, at) => (point.origin === 'requester' ? [at] : []))
  const targets = points.flatMap((point, at) => (point.origin === 'requester' ? [] : [[at]]))
  const groups = requester.length === 0 ? targets : [requester, ...targets]
  if (groups.length <= 1) {
    const only = await runFocusCall(input, points)
    return {
      ...only,
      calls: [{ answers: points.map((_, at) => at), findings: only.result.findings }],
    }
  }
  const runs = await Promise.all(
    groups.map((group) =>
      runFocusCall(
        input,
        group.map((at) => points[at] as FocusPoint),
      ),
    ),
  )
  const answers: FocusAnswer[] = []
  groups.forEach((group, run) =>
    group.forEach((at, nth) => {
      answers[at] = (runs[run] as CallRun).answers[nth] as FocusAnswer
    }),
  )
  const results = runs.map((run) => run.result)
  const first = results.find((result) => result.error === undefined) ?? (results[0] as PillarResult)
  const calls = groups.map((group, run) => ({
    answers: group,
    findings: (results[run] as PillarResult).findings,
  }))
  // `first` is a call that worked when one did, so it carries an error only when every call failed.
  const result: PillarResult = {
    ...first,
    skills: [...new Set(results.flatMap((entry) => entry.skills))],
    findings: results.flatMap((entry) => entry.findings),
    usage: results.reduce<Usage | null>((sum, entry) => addUsage(sum, entry.usage), null),
    friction: results.flatMap((entry) => entry.friction ?? []),
    failedAttempts: results.flatMap((entry) => entry.failedAttempts),
    ...timeouts(results),
    ...unfinishedOf(results),
  }
  if (result.friction?.length === 0) delete result.friction
  return { result, answers, calls }
}
