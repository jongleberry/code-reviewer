import { ReviewError } from '../finding.mts'
import { IMPACT_KINDS, type Impact, type ImpactKind } from '../impact.mts'

/** The kinds of change a case accepts as the verifier's `impact`; any one of them passes. */
export type ExpectedImpactField = { expectedImpact?: ImpactKind[] }

/** The verdict on `expectedImpact`; `kind` is absent when the output held no valid impact. */
export type ImpactGrade = { passed: boolean; expected: ImpactKind[]; kind?: ImpactKind }

/** Parses a case's optional `expectedImpact`: one kind, or a non-empty array of distinct kinds. */
export function parseExpectedImpact(value: unknown, where: string): ExpectedImpactField {
  if (value === undefined) return {}
  const list = Array.isArray(value) ? (value as unknown[]) : [value]
  const known = (entry: unknown): entry is ImpactKind => IMPACT_KINDS.some((kind) => kind === entry)
  if (list.length === 0 || !list.every(known) || new Set(list).size !== list.length)
    throw new ReviewError(
      `${where}: expectedImpact must be one of ${IMPACT_KINDS.join(', ')} or a non-empty array of distinct ones`,
    )
  return { expectedImpact: list }
}

/** Passes when the output's impact is one of the accepted kinds; its basis is not graded. */
export function gradeExpectedImpact(
  expected: ImpactKind[],
  impact: Impact | undefined,
): ImpactGrade {
  return impact === undefined
    ? { passed: false, expected }
    : { passed: expected.includes(impact.kind), expected, kind: impact.kind }
}

/** The summary line for cases that declare an impact; nothing when none do. */
export function renderExpectedImpact(passed: number, total: number): string[] {
  return total === 0
    ? []
    : ['', `Impact as expected: ${passed} of ${total} cases (the kind in the parsed \`impact\`).`]
}
