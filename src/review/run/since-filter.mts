import type { Finding } from '../finding.mts'

/**
 * The verifier's output as a follow-up keeps it: a new finding below `high` must sit in a file
 * changed since the last review. One that confirms a finding the earlier review carried (a source at
 * or past `pillarCount`), credits another reviewer's thread or names no path stays. The dropped ones
 * are kept as `unchangedSinceLastReview`. With no changed file known, nothing is dropped.
 */
export function keepChangedFiles<T extends { findings: Finding[]; sources: number[][] }>(
  output: T,
  changed: ReadonlySet<string>,
  pillarCount: number,
): T & { unchangedSinceLastReview?: Finding[] } {
  if (changed.size === 0) return output
  const findings: Finding[] = []
  const sources: number[][] = []
  const dropped: Finding[] = []
  output.findings.forEach((finding, index) => {
    const own = output.sources[index] ?? []
    const carried = own.some((source) => source >= pillarCount) || finding.raisedBy !== undefined
    const severe = finding.severity === 'blocking' || finding.severity === 'high'
    if (carried || severe || finding.path === undefined || changed.has(finding.path)) {
      findings.push(finding)
      sources.push(own)
    } else dropped.push(finding)
  })
  return {
    ...output,
    findings,
    sources,
    ...(dropped.length === 0 ? {} : { unchangedSinceLastReview: dropped }),
  }
}
