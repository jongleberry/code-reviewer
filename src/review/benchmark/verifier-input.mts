import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { ReviewError, type Finding } from '../finding.mts'
import { BENCH_PILLARS } from '../guard.mts'
import type { Pillar } from '../pillar-name.mts'
import { impactLines, withImpact } from '../run/impact-prompt.mts'
import type { EvalCase } from './cases.mts'
import { caseRevision } from './fixture.mts'
import { COMPARISON_PILLAR } from './pillar-applies.mts'
import { currentAssignment, type RawResult } from './judge-all.mts'

/** Pillar findings handed to the verifier, plus the labels derived from the pillar judge. */
export type VerifierInput = {
  findings: Finding[]
  /** Input index of a judged-real finding, and the index of the case expectation it raises. */
  real: Array<[number, number]>
  /** Pairs of (original, planted copy filed under another pillar) the verifier should merge. */
  planted: Array<[number, number]>
}

export type InputDeps = { readFile(path: string): string; exists(path: string): boolean }

function otherPillar(pillar: Pillar): Pillar {
  return pillar === 'design' ? 'correctness' : 'design'
}

/**
 * Gathers every pillar's saved findings for one case from a pillar bench output directory. A
 * finding the judge matched to an expectation is "real"; each real finding gets a planted copy
 * under another pillar to test deduplication. Returns null when no pillar result exists, and
 * throws when a pillar with labels has no current judgement, since its real findings are unknown.
 * A case that expects a `congruence` finding or an impact, lists notes to answer, or judges an earlier review, gets an
 * empty input instead of null: no pillar run can produce those, so the verifier is
 * measured on the case alone.
 */
export function collectVerifierInput(
  item: EvalCase,
  findingsFrom: string,
  judgeModel: string,
  deps: InputDeps,
): VerifierInput | null {
  const findings: Finding[] = []
  const real: Array<[number, number]> = []
  let found = false
  for (const pillar of BENCH_PILLARS) {
    // The correctness run of a coverage case is a comparison arm graded on the coverage expectation;
    // its findings would duplicate the coverage run's, so the verifier reads only the coverage run.
    if (item.coverageFiles !== undefined && pillar === COMPARISON_PILLAR) continue
    const path = join(findingsFrom, 'raw', pillar, `${item.id}.json`)
    if (!deps.exists(path)) continue
    const raw = JSON.parse(deps.readFile(path)) as RawResult
    if ('error' in raw) continue
    found = true
    const offset = findings.length
    findings.push(...raw.findings)
    const targets = item.expected
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.pillar === pillar)
    const assignment = currentAssignment(
      raw,
      targets.map(({ entry }) => entry),
      judgeModel,
    )
    if (assignment === undefined && targets.length > 0) {
      throw new ReviewError(`${pillar} findings are not judged by ${judgeModel}.`)
    }
    assignment?.forEach((at, position) => {
      if (at !== null) real.push([offset + at, (targets[position] as { index: number }).index])
    })
  }
  if (!found) {
    const verifierOnly =
      item.answerable !== undefined ||
      item.followUp !== undefined ||
      item.expectedImpact !== undefined ||
      item.expected.some((entry) => entry.pillar === 'congruence')
    return verifierOnly ? { findings: [], real: [], planted: [] } : null
  }
  const planted: Array<[number, number]> = real.map(([index]) => {
    const original = findings[index] as Finding
    findings.push({ ...original, pillar: otherPillar(original.pillar) })
    return [index, findings.length - 1]
  })
  return { findings, real, planted }
}

/**
 * How many findings the saved pillar results of a case hold, or undefined when it has none (the
 * case is skipped). These are the planted findings a `roundsCheck` indexes, before any copies.
 */
export function countSavedFindings(
  item: EvalCase,
  findingsFrom: string,
  deps: InputDeps,
): number | undefined {
  let count: number | undefined
  for (const pillar of BENCH_PILLARS) {
    const path = join(findingsFrom, 'raw', pillar, `${item.id}.json`)
    if (!deps.exists(path)) continue
    const raw = JSON.parse(deps.readFile(path)) as RawResult
    if (!('error' in raw)) count = (count ?? 0) + raw.findings.length
  }
  return count
}

export type VerifierRun = {
  verifierPrompt: string
  model: string
  maxTurns: number
  /** The `pluginSettings` object limiting the run to the rule plugins; omitted when unknown. */
  settings?: object
  /** The harness running the verifier when it is not Claude; Claude when omitted. */
  harness?: string
  /** Lets a non-Claude harness read outside the checkout, as its adapter requires. */
  readsOutsideCheckout?: boolean
  /** The follow-up rounds offered to the verifier; set only above 0, so an arm without them keeps its resume key. */
  followUpRounds?: number
  /** The text of `follow-up.md` the subagents are given; set with `followUpRounds`, so an edit to it re-runs a saved result. */
  followUpPrompt?: string
}

/** Identifies everything a verifier output depends on, including the staged rules' digest. */
export function verifierRunInputs(
  item: EvalCase,
  input: VerifierInput,
  run: VerifierRun,
  rules: string,
): string {
  const payload = JSON.stringify({
    ...caseRevision(item),
    isolatedGitHistory: true,
    input,
    run,
    rules,
    answerable: item.answerable,
    followUp: item.followUp,
    // The text and schema, so an edit to either re-runs a saved result. Absent for a case that is
    // not asked for its impact, so its key does not change.
    impact:
      item.expectedImpact === undefined
        ? undefined
        : [impactLines(true), withImpact({ properties: {} }, true)],
  })
  return createHash('sha256').update(payload).digest('hex')
}
