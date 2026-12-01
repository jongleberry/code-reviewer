import type { RunFacts } from './facts.mts'
import { RUN_EXIT, runLine, type Counts, type RunLine } from './output.mts'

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
    flags: facts.flags,
    costUsd: summary.costUsd as number,
    tokens: facts.tokens,
    mode: summary.mode as string,
    approvalCheck: (summary.approvalCheck ?? null) as RunLine['approvalCheck'],
  }
}

/** The line for a review that stopped, with the claim already dropped by `review`. */
export function failedLine(base: Partial<RunLine>, summary: Record<string, unknown>): RunLine {
  const reason = summary.error as string
  const leftover = summary.abortError === undefined ? [] : [summary.abortError as string]
  return runLine('error', RUN_EXIT.failed, {
    ...base,
    reason,
    problems: leftover,
    attention: [reason, ...leftover],
  })
}
