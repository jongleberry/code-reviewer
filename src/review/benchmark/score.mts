import type { BenchEffort } from '../../harness/types.mts'
import type { Finding, Severity } from '../finding.mts'
import type { Pillar } from '../pillar-name.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'
import { expectedFor } from './pillar-applies.mts'
import type { BaselineSummary } from './baseline.mts'
import type { RulesGroupsMode } from './rules-groups-option.mts'
import type { Usage } from './usage.mts'
import { summarizeUsage, type UsageSummary } from './usage-summary.mts'
import {
  summarizeFindingChecks,
  type FindingChecksGrade,
  type FindingChecksSummary,
} from './expected-findings.mts'
import { summarizeVerdicts, type VerdictGrade, type VerdictSummary } from './expected-verdict.mts'
import { summarizeSkills, type SkillCase, type SkillsSummary } from './skills-score.mts'

const LINE_TOLERANCE = 10

export type CaseScore = {
  id: string
  kind: EvalCase['kind']
  expected: number
  matched: number
  severityAgreed: number
  /** Blocking or high findings on a negative case. */
  falseAlarms: number
  findings: number
  unmatched: number
  /** The verdict the findings reach; absent when the case states no `expectedVerdict`. */
  verdict?: VerdictGrade
  /** The `requiredFinding` and `forbiddenPaths` checks; absent when the case states none. */
  findingChecks?: FindingChecksGrade
}

export type PillarSummary = {
  pillar: Pillar
  cases: number
  recall: number | null
  severityAgreement: number | null
  negativeCases: number
  /** Share of negative cases with at least one blocking or high finding. */
  falseAlarmRate: number | null
  meanFindings: number | null
  skills: SkillsSummary
  usage: UsageSummary
  /** The harness that ran the pillar agent when it was not Claude: cost and loaded skills are then not reported. */
  harness?: string
  /** Shell prefixes `bench --shell` granted to the pillar agent; such rows are an experiment. */
  shell?: string[]
  /** Paths `bench --only-path` limited the shown diff to; such rows are an experiment. */
  onlyPath?: string[]
  /** The `--rules-groups` mode the `rules` pass ran in, and the groups of each case; such rows are an experiment. */
  rulesGroups?: RulesGroupsMode
  groups?: Record<string, string[][]>
  /** The `--effort` the pillar agent ran at when it was not the default: a review does not use it. */
  effort?: BenchEffort
  /** Cases stating `expectedVerdict` and how many the pillar's findings met; absent when none do. */
  verdict?: VerdictSummary
  /** Cases stating `requiredFinding` or `forbiddenPaths` and how many the findings met; absent when none do. */
  findingChecks?: FindingChecksSummary
  /** Paired control comparison; present only with `--baseline`. */
  baseline?: BaselineSummary
}

const RANK: Record<Severity, number> = { blocking: 0, high: 1, medium: 2, low: 3 }

function normalize(path: string): string {
  return path.replace(/^\.\//u, '').replace(/^\/+/u, '')
}

/** A finding matches when the path agrees and its line falls near the expected range. */
export function matches(
  expected: ExpectedFinding,
  finding: Finding,
  tolerance = LINE_TOLERANCE,
): boolean {
  if (expected.path === null) return true
  if (finding.path === undefined || normalize(finding.path) !== normalize(expected.path))
    return false
  if (expected.lines === null || finding.line === undefined) return true
  const [start, end] = expected.lines
  const low = (finding.startLine ?? finding.line) - tolerance
  const high = finding.line + tolerance
  return high >= start && low <= end
}

function isAlarm(finding: Finding): boolean {
  return RANK[finding.severity] <= RANK.high
}

/**
 * Scores one pillar's findings for one case; each finding can satisfy one expectation. A judge
 * `assignment` (finding index per expected entry) replaces location matching when given.
 */
export function scoreCase(
  item: EvalCase,
  pillar: Pillar,
  findings: readonly Finding[],
  assignment?: ReadonlyArray<number | null>,
): CaseScore {
  const targets = expectedFor(item, pillar)
  const used = new Set<number>()
  let matched = 0
  let severityAgreed = 0
  for (const [position, target] of targets.entries()) {
    const at =
      assignment === undefined
        ? findings.findIndex((finding, index) => !used.has(index) && matches(target, finding))
        : (assignment[position] ?? -1)
    if (!Number.isInteger(at) || at < 0 || at >= findings.length || used.has(at)) continue
    used.add(at)
    matched += 1
    const found = findings[at] as Finding
    if (Math.abs(RANK[found.severity] - RANK[target.severity]) <= 1) severityAgreed += 1
  }
  return {
    id: item.id,
    kind: item.kind,
    expected: targets.length,
    matched,
    severityAgreed,
    falseAlarms: item.kind === 'negative' ? findings.filter(isAlarm).length : 0,
    findings: findings.length,
    unmatched: findings.length - used.size,
  }
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator
}

function sum(scores: readonly CaseScore[], pick: (score: CaseScore) => number): number {
  return scores.reduce((total, score) => total + pick(score), 0)
}

export function summarizePillar(
  pillar: Pillar,
  scores: readonly CaseScore[],
  skillCases: readonly SkillCase[] = [],
  skillsAvailable: boolean | null = null,
  usages: readonly Usage[] = [],
): PillarSummary {
  const negatives = scores.filter((score) => score.kind === 'negative')
  const matched = sum(scores, (score) => score.matched)
  const verdict = summarizeVerdicts(scores.map((score) => score.verdict))
  const findingChecks = summarizeFindingChecks(scores.map((score) => score.findingChecks))
  return {
    pillar,
    cases: scores.length,
    recall: ratio(
      matched,
      sum(scores, (score) => score.expected),
    ),
    severityAgreement: ratio(
      sum(scores, (score) => score.severityAgreed),
      matched,
    ),
    negativeCases: negatives.length,
    falseAlarmRate: ratio(
      negatives.filter((score) => score.falseAlarms > 0).length,
      negatives.length,
    ),
    meanFindings: ratio(
      sum(scores, (score) => score.findings),
      scores.length,
    ),
    skills: summarizeSkills(skillCases, skillsAvailable),
    usage: summarizeUsage(usages),
    ...(verdict === undefined ? {} : { verdict }),
    ...(findingChecks === undefined ? {} : { findingChecks }),
  }
}

function pct(value: number | null): string {
  return value === null ? 'n/a' : `${Math.round(value * 100)}%`
}

/** Renders pillar summaries as a markdown table; control columns appear with a baseline. */
export function renderSummaryTable(summaries: readonly PillarSummary[]): string {
  const paired = summaries.some((s) => s.baseline !== undefined)
  const rows = summaries.map((s) => {
    const base = s.baseline
    const extra = paired
      ? ` ${pct(base?.controlRecall ?? null)} | ${pct(base?.lift ?? null)} |`
      : ''
    const skills =
      s.harness === undefined
        ? `${pct(s.skills.loaded)} | ${pct(s.skills.groundedRecall)}`
        : 'not reported | not reported'
    return `| ${s.pillar} | ${s.cases} | ${pct(s.recall)} | ${pct(s.severityAgreement)} | ${pct(s.falseAlarmRate)} (${s.negativeCases}) | ${s.meanFindings === null ? 'n/a' : s.meanFindings.toFixed(1)} | ${skills} |${extra}`
  })
  const head = paired ? ' Control recall | Lift |' : ''
  return [
    `| Pillar | Cases | Recall | Severity agreement | False alarms (negatives) | Findings per PR | Skills loaded | Grounded recall |${head}`,
    `| --- | --- | --- | --- | --- | --- | --- | --- |${paired ? ' --- | --- |' : ''}`,
    ...rows,
  ].join('\n')
}
