import type { ReviewVerifierOutput } from './verify-output.mts'
import type { Usage } from '../benchmark/usage.mts'
import type { Finding } from '../finding.mts'
import { joinedCommands } from './pillar-output.mts'
import type { PillarResult } from './types.mts'

/** A finding a pillar returned and whether the verifier kept it. */
export type ReportFinding = Finding & { dropped: boolean; droppedReason?: string }

export type ReportPillar = Pick<
  PillarResult,
  'commands' | 'commandOutputBytes' | 'commandOutputCutMarker'
> & {
  pillar: PillarResult['pillar']
  model: string
  skills: string[]
  inlinedSkills?: string[]
  usage: Usage | null
  /** Set when the pillar never answered; its failed attempts still cost money. */
  error?: string
  failedAttempts: PillarResult['failedAttempts']
  findings: ReportFinding[]
}

/** Each pillar's findings, marked dropped (with the verifier's reason) when no output finding keeps them. */
export function markDropped(
  pillars: readonly PillarResult[],
  output: ReviewVerifierOutput | undefined,
): ReportPillar[] {
  const kept = new Set(output?.sources.flat() ?? [])
  return pillars.map((result, position) => {
    const start = pillars
      .slice(0, position)
      .reduce((total, earlier) => total + earlier.findings.length, 0)
    return {
      pillar: result.pillar,
      model: result.model,
      skills: result.skills,
      ...(result.inlinedSkills && { inlinedSkills: result.inlinedSkills }),
      ...joinedCommands([result]),
      usage: result.usage,
      ...(result.error === undefined ? {} : { error: result.error }),
      failedAttempts: result.failedAttempts,
      findings: result.findings.map((finding, at): ReportFinding => {
        const here = start + at
        if (output === undefined || kept.has(here)) return { ...finding, dropped: false }
        const reason = output.dropped.get(here)
        return {
          ...finding,
          dropped: true,
          ...(reason === undefined ? {} : { droppedReason: reason }),
        }
      }),
    }
  })
}

export function renderPillarSkills(result: ReportPillar, selected: readonly string[]): string[] {
  if (result.inlinedSkills === undefined)
    return [`Skills loaded: ${result.skills.join(', ') || 'none'}`]
  const inlined = result.inlinedSkills
  const lines = [`Skills inlined: ${inlined.join(', ') || 'none'}`]
  if (result.pillar === 'rules') {
    const omitted = selected.filter((name) => !inlined.includes(name))
    if (omitted.length > 0) lines.push(`Skills omitted: ${omitted.join(', ')}`)
  }
  return lines
}
