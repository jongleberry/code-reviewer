import type { ReviewDeps } from '../cli/deps.mts'
import { resolveRun } from '../review/index.mts'
import { maskSecrets } from '../review/secrets.mts'
import { readFailedSteps } from '../tracker/failures.mts'
import { asRecord, asString } from '../tracker/json.mts'
import type { TrackerIo } from '../tracker/types.mts'
import type { postOrHold } from './decide.mts'
import { fallbackLines, type RunFacts } from './facts.mts'
import { RUN_EXIT, runLine, type Counts, type RunLine } from './output.mts'

export async function runSettings(deps: ReviewDeps, repo: string) {
  const target = await deps.targetConfig(repo)
  const settings = resolveRun(deps.configs(), repo, target.config)
  // A stale config key belongs in problems, never in attention.
  const removedKeys = settings.removed.map((key) => `${key}: removed setting, ignored; delete it`)
  return { settings, removedKeys }
}

export function runNotes(
  facts: Pick<RunFacts, 'flags' | 'fallbacks'>,
  result: Awaited<ReturnType<typeof postOrHold>>,
): string[] {
  return [
    ...facts.fallbacks,
    ...facts.flags
      .filter((flag) => 'paths' in result || flag.action === 'notify')
      .map(
        (flag) =>
          `flag ${flag.kind}${flag.where === undefined ? '' : ` (${flag.where})`}: ${flag.concern}`,
      )
      .map((line) => maskSecrets(line, 'paths' in result ? result.paths : undefined)),
  ]
}

export function reviewFields(
  base: Partial<RunLine>,
  summary: Record<string, unknown>,
  facts: RunFacts,
): Partial<RunLine> {
  return {
    ...base,
    verdict: summary.verdict as string,
    findings: summary.findings as Counts,
    questions: facts.questions,
    flags: facts.flags.map((flag) => flag.kind),
    friction: facts.friction,
    costUsd: summary.costUsd as number,
    tokens: facts.tokens,
    mode: summary.mode as string,
  }
}

/**
 * The usage limit that stopped a review, from the failed steps it saved; null when no step hit one.
 * The steps keep what the harness said, so the line carries it without parsing the reason.
 */
function usageLimitOf(steps: readonly unknown[]): RunLine['usageLimit'] {
  for (const step of steps) {
    const row = asRecord(step)
    if (row.failure !== 'usage_limit') continue
    const reset = asRecord(row.usageLimit)
    return {
      harness: asString(row.harness) as string,
      resetText: asString(reset.resetText),
      resetsAt: asString(reset.resetsAt),
    }
  }
  return null
}

/** The line for a review that stopped, with the claim already dropped by `review`. */
export function failedLine(
  base: Partial<RunLine>,
  summary: Record<string, unknown>,
  io: TrackerIo,
): RunLine {
  const { runDir } = base
  const steps = runDir == null ? [] : readFailedSteps((path) => io.read(path), runDir)
  const reason = summary.error as string
  const leftover = summary.abortError === undefined ? [] : [summary.abortError as string]
  return runLine('error', RUN_EXIT.failed, {
    ...base,
    usageLimit: usageLimitOf(steps),
    reason,
    problems: leftover,
    attention: [reason, ...fallbackLines(steps), ...leftover],
  })
}
