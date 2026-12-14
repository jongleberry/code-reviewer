import { SEVERITIES, type Finding } from '../finding.mts'
import type { PillarResult } from './types.mts'

export function passName({ pillar, sample }: PillarResult): string {
  return sample === undefined || sample === 1 ? pillar : `${pillar}.${sample}`
}

type Candidate = Finding & { sampleSources?: number[] }

/** Keep the raw report positions tied to verifier indices even when two passes agree. */
export function groupFindings(pillars: readonly PillarResult[]) {
  const findings: Candidate[] = []
  const indices: number[] = []
  const members: Finding[][] = []
  for (const { sample, findings: raw } of pillars) {
    for (const finding of raw) {
      const index =
        sample === undefined
          ? -1
          : findings.findIndex(
              (other, at) =>
                other.sampleSources !== undefined &&
                !other.sampleSources.includes(sample) &&
                (members[at] as Finding[]).every((member) => sameClaim(member, finding)),
            )
      if (index < 0 || sample === undefined) {
        members.push([finding])
        indices.push(findings.length)
        findings.push(sample === undefined ? finding : { ...finding, sampleSources: [sample] })
        continue
      }
      indices.push(index)
      const group = members[index] as Finding[]
      group.push(finding)
      const prior = findings[index] as Candidate
      const strongest =
        SEVERITIES.indexOf(finding.severity) < SEVERITIES.indexOf(prior.severity) ? finding : prior
      findings[index] = {
        ...strongest,
        sampleSources: [...(prior.sampleSources as number[]), sample],
      }
    }
  }
  return { findings, indices }
}

function sameClaim(a: Finding, b: Finding): boolean {
  return (
    a.path === b.path &&
    a.side === b.side &&
    a.line !== undefined &&
    b.line !== undefined &&
    (a.startLine ?? a.line) <= b.line &&
    (b.startLine ?? b.line) <= a.line &&
    a.title === b.title &&
    a.body === b.body &&
    a.preExisting === b.preExisting
  )
}
