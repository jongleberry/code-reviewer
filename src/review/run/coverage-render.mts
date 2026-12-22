import type { CoverageReport } from './coverage-step.mts'

const list = (paths: readonly string[]) => paths.map((path) => `\`${path}\``).join(', ')

/** The report section on the coverage pass: whether it ran, what it covered, what the cap left out and its cost. */
export function renderCoverage(coverage: CoverageReport | undefined): string[] {
  if (coverage === undefined) return []
  const head = '### Coverage pass'
  if (!coverage.ran) return [`${head}\n\nDid not run: ${coverage.reason}.`]
  const cost =
    coverage.costUsd === null
      ? 'unknown'
      : `$${coverage.costUsd.toFixed(2)}${coverage.partialCost ? ' (partial)' : ''}`
  const lines = [
    `Ran ${coverage.subagents} subagent${coverage.subagents === 1 ? '' : 's'}, cost ${cost}.`,
    `Covered: ${coverage.covered.length === 0 ? 'none' : list(coverage.covered)}.`,
    ...(coverage.failed.length === 0
      ? []
      : [`Not read by the coverage pass, its run failed: ${list(coverage.failed)}.`]),
    ...(coverage.leftOut.length === 0 ? [] : [`Left out by the cap: ${list(coverage.leftOut)}.`]),
  ]
  return [`${head}\n\n${lines.join('\n')}`]
}
