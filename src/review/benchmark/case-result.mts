import { join } from 'node:path'

import type { BenchEffort } from '../../harness/types.mts'
import type { ExcerptsMode } from '../context/types.mts'
import type { Finding } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import type { EvalCase } from './cases.mts'
import type { BenchDeps } from './cli.mts'
import { currentAssignment, type RawResult } from './judge-all.mts'
import { expectedFor } from './pillar-applies.mts'
import { gradeVerdict, type VerdictGrade } from './expected-verdict.mts'
import { gradeFindingChecks, type FindingChecksGrade } from './expected-findings.mts'
import { otherHarness } from './harness-option.mts'
import type { RulesGroupsRecord } from './rules-groups-option.mts'
import { creditedFindings } from './credited.mts'
import { scoreCase, type CaseScore } from './score.mts'
import type { Usage } from './usage.mts'
import { expectedReadsFor, scoreReads, type ReadCase } from './reads-score.mts'
import { expectedFrictionFor, gradeFriction, type FrictionCase } from './expected-friction.mts'
import { expectedSkillsFor, scoreSkills, type SkillCase } from './skills-score.mts'

export type CaseResult =
  | {
      error: string
      usage: Usage | null
      excerpts: ExcerptsMode | null
      harness: string | null
      shell: string[] | null
      onlyPath: string[] | null
      rulesGroups: RulesGroupsRecord | null
      effort: BenchEffort | null
    }
  | {
      score: CaseScore
      skillCase: SkillCase | null
      /** Expected reads opened; separate from the finding score. Null when the case expects none. */
      readCase: ReadCase | null
      /** Whether the friction the run reported was as the case expects; null when it states nothing for this pillar. */
      frictionCase: FrictionCase | null
      skillTool: boolean
      /** What the saved result records of its run, for `--record`; absent fields are older results. */
      provenance: {
        model?: string
        selected?: string[]
        selectAll?: boolean
        loadsOnly?: boolean
        rulesDir?: string
      }
      usage: Usage | null
      /** The `--excerpts` arm of the run; null when the flag was not given. */
      excerpts: ExcerptsMode | null
      /** Distinct skills the run loaded; null for a result saved before they were recorded. */
      skillLoads: number | null
      /** The harness recorded on the result; null for Claude and for results saved before it was recorded. */
      harness: string | null
      /** The shell prefixes recorded on the result; null for a normal run. */
      shell: string[] | null
      /** The `--only-path` paths recorded on the result; null for a normal run. */
      onlyPath: string[] | null
      /** The `--rules-groups` mode and groups recorded on the result; null for a normal run. */
      rulesGroups: RulesGroupsRecord | null
      /** The `--effort` recorded on the result; null for the default and for older results. */
      effort: BenchEffort | null
    }

/**
 * Reads one saved raw result and scores it. With `judge`, a result lacking a current judgement
 * is an error rather than a location-matched score.
 */
export function readCaseResult(
  item: EvalCase,
  pillar: Pillar,
  out: string,
  judge: string | undefined,
  deps: Pick<BenchDeps, 'exists' | 'readFile'>,
): CaseResult {
  const path = join(out, 'raw', pillar, `${item.id}.json`)
  if (!deps.exists(path))
    return {
      error: 'not run',
      usage: null,
      excerpts: null,
      harness: null,
      shell: null,
      onlyPath: null,
      rulesGroups: null,
      effort: null,
    }
  const raw = JSON.parse(deps.readFile(path)) as RawResult
  // Results saved before usage was recorded have none: missing, not zero.
  const usage = raw.usage ?? null
  const excerpts = raw.excerpts ?? null
  const harness = raw.harness ?? null
  const shell = raw.shell ?? null
  const onlyPath = raw.onlyPath ?? null
  const effort = raw.effort ?? null
  const rulesGroups =
    raw.rulesGroups === undefined
      ? null
      : { rulesGroups: raw.rulesGroups, groups: raw.groups as string[][] }
  const labels = { excerpts, harness, shell, onlyPath, rulesGroups, effort }
  if ('error' in raw) return { error: raw.error, usage, ...labels }
  let assignment: ReturnType<typeof currentAssignment>
  if (judge !== undefined) {
    const expected = expectedFor(item, pillar)
    assignment = currentAssignment(raw, expected, judge)
    // Unjudged cases stay out of judged metrics rather than falling back to locations.
    if (assignment === undefined) return { error: 'not judged', usage, ...labels }
  }
  const score = scoreCase(item, pillar, raw.findings, assignment)
  const wanted = expectedSkillsFor(item, pillar)
  const caught = score.expected > 0 && score.matched === score.expected
  // Results saved before skills were recorded count as nothing loaded. Another harness reports no
  // loaded skills at all: its skill telemetry is unknown, not zero, so no skill case is scored.
  const skillCase =
    wanted.length > 0 && otherHarness(harness ?? undefined) === undefined
      ? scoreSkills(item, wanted, raw.skills ?? [], caught)
      : null
  const readList = expectedReadsFor(item, pillar)
  const wantedFriction = expectedFrictionFor(item, pillar)
  return {
    score: {
      ...score,
      ...verdictField(item, raw.findings),
      ...checksField(item, pillar, raw.findings, assignment),
    },
    skillCase,
    readCase: readList.length > 0 ? scoreReads(item, readList, raw) : null,
    frictionCase:
      wantedFriction === undefined ? null : gradeFriction(item, wantedFriction, raw.friction),
    skillTool: raw.skillTool !== false,
    provenance: {
      ...(raw.model === undefined ? {} : { model: raw.model }),
      ...(raw.selected === undefined ? {} : { selected: raw.selected }),
      ...(raw.selectAll === undefined ? {} : { selectAll: raw.selectAll }),
      ...(raw.loadsOnly === undefined ? {} : { loadsOnly: raw.loadsOnly }),
      ...(raw.rulesDir === undefined ? {} : { rulesDir: raw.rulesDir }),
    },
    usage,
    excerpts,
    skillLoads: raw.skills?.length ?? null,
    harness,
    shell,
    onlyPath,
    rulesGroups,
    effort,
  }
}

function verdictField(item: EvalCase, findings: readonly Finding[]): { verdict?: VerdictGrade } {
  const verdict = gradeVerdict(item, findings)
  return verdict === undefined ? {} : { verdict }
}

/**
 * The case's finding checks for one pillar run. `requiredFinding` is graded only for the pillar it
 * belongs to (its `pillar`, or any pillar the case expects a finding from), and only on the
 * finding credited to that pillar's expected claim, as `bench-verifier` grades it; `forbiddenPaths`
 * covers every finding of every run.
 */
function checksField(
  item: EvalCase,
  pillar: Pillar,
  findings: readonly Finding[],
  assignment: ReadonlyArray<number | null> | undefined,
): { findingChecks?: FindingChecksGrade } {
  const { requiredFinding, forbiddenPaths } = item
  const applies =
    requiredFinding !== undefined &&
    (requiredFinding.pillar ?? pillar) === pillar &&
    expectedFor(item, pillar).length > 0
  const findingChecks = gradeFindingChecks(
    {
      ...(applies ? { requiredFinding } : {}),
      ...(forbiddenPaths === undefined ? {} : { forbiddenPaths }),
    },
    findings,
    creditedFindings(item, pillar, findings, assignment),
  )
  return findingChecks === undefined ? {} : { findingChecks }
}
