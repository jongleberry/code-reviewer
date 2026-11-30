import { resolve } from 'node:path'

import { ReviewError, SEVERITIES, type Severity } from '../finding.mts'
import { PILLARS, type Pillar } from '../pillar-name.mts'
import type { ReviewTarget } from '../targets.mts'
import { parseExpectedRules, type ExpectedRule } from './expected-rules.mts'
import { parseExpectedReads } from './reads-score.mts'
import { parseForbiddenFixText } from './forbidden-fix-text.mts'
import { parseUnwantedSkills } from './unwanted-skills.mts'
import type { ExpectedSkill } from './skills-score.mts'
import { parseAnswerable, type AnswerableCase } from './answerable-case.mts'
import { parseExpectedSkills } from './expected-skills.mts'
import { parseFollowUp, type FollowUpCase } from './followup-case.mts'
import { parseApprovalCheckCase, type ApprovalCheckCase } from './approval-check-case.mts'
import { parseFocusFields, type FocusFields } from './focus-case.mts'
import { appliesToPillar } from './pillar-applies.mts'
import { parseReviewedAt, type ReviewedAt } from './reviewed-at.mts'
import { parseSelectionTargets } from './selection-targets.mts'

export type ExpectedFinding = {
  pillar: Pillar
  severity: Severity
  path: string | null
  lines: [number, number] | null
  claim: string
}

type CaseBase = FocusFields & {
  id: string
  title: string
  kind: 'positive' | 'negative'
  reason: string
  expected: ExpectedFinding[]
  expectedSkills?: ExpectedSkill[]
  expectedReads?: string[]
  expectedRules?: ExpectedRule[]
  unwantedSkills?: string[]
  /** Literal strings no final finding's `fix` or `suggestion` may contain; graded by `bench-verifier`. */
  forbiddenFixText?: string[]
  expectedTargets?: string[]
  unwantedTargets?: string[]
  answerable?: AnswerableCase[]
  /** The earlier review a follow-up case judges; a fixture case only, with a `reviewed/` tree. */
  followUp?: FollowUpCase
  /** The review `bench-approval-check` starts from and the findings the check must not add. */
  approvalCheck?: ApprovalCheckCase
}

/** A real pull request, cloned and exported with git. */
export type RepoCase = CaseBase & {
  repo: string
  pr: number
  baseSha: string
  headSha: string
  body?: string
}

/** A synthetic case: a directory holding `base/`, `head/`, `pr.md`, and optional `context.md`. */
export type FixtureCase = CaseBase & { fixture: string; fixtureDir: string; repoId?: string }

export type EvalCase = (RepoCase | FixtureCase) & ReviewedAt

export const isFixtureCase = (item: EvalCase): item is FixtureCase => 'fixture' in item

const REPO_FIELDS = ['repo', 'pr', 'baseSha', 'headSha'] as const
type Json = Record<string, unknown>
const SHA_RE = /^[0-9a-f]{40}$/u
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u
const isRecord = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function fail(where: string, message: string): never {
  throw new ReviewError(`${where}: ${message}`)
}

function str(record: Json, field: string, where: string): string {
  const value = record[field]
  if (typeof value !== 'string') fail(where, `${field} must be a string`)
  return value
}

function lines(value: unknown, where: string): [number, number] | null {
  if (value === null || value === undefined) return null
  if (!Array.isArray(value) || value.length !== 2) fail(where, 'lines must be [start, end] or null')
  const [start, end] = value as unknown[]
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    (start as number) < 1 ||
    (end as number) < (start as number)
  )
    fail(where, 'lines must be ascending positive integers')
  return [start as number, end as number]
}

function expected(raw: unknown, where: string): ExpectedFinding {
  if (!isRecord(raw)) fail(where, 'must be an object')
  const pillar = PILLARS.find((name) => name === raw.pillar) ?? fail(where, 'unknown pillar')
  const severity =
    SEVERITIES.find((name) => name === raw.severity) ?? fail(where, 'unknown severity')
  const path = typeof raw.path === 'string' && raw.path.length > 0 ? raw.path : null
  return { pillar, severity, path, lines: lines(raw.lines, where), claim: str(raw, 'claim', where) }
}

function source(
  raw: Json,
  where: string,
  baseDir: string,
): Omit<RepoCase, keyof CaseBase> | Pick<FixtureCase, 'fixture' | 'fixtureDir' | 'repoId'> {
  if (raw.fixture !== undefined) {
    if (REPO_FIELDS.some((field) => raw[field] !== undefined))
      fail(where, 'a fixture case must not set repo, pr, baseSha, or headSha')
    const fixture = str(raw, 'fixture', where)
    if (fixture.length === 0) fail(where, 'fixture must be a directory')
    if (raw.repoId === undefined) return { fixture, fixtureDir: resolve(baseDir, fixture) }
    const repoId = str(raw, 'repoId', where)
    if (!REPO_RE.test(repoId)) fail(where, 'repoId must be owner/name')
    return { fixture, fixtureDir: resolve(baseDir, fixture), repoId }
  }
  const repo = str(raw, 'repo', where)
  if (!REPO_RE.test(repo)) fail(where, 'repo must be owner/name')
  const baseSha = str(raw, 'baseSha', where)
  const headSha = str(raw, 'headSha', where)
  if (!SHA_RE.test(baseSha) || !SHA_RE.test(headSha))
    fail(where, 'baseSha and headSha must be full SHAs')
  if (!Number.isInteger(raw.pr) || (raw.pr as number) <= 0)
    fail(where, 'pr must be a positive integer')
  const origin = { repo, pr: raw.pr as number, baseSha, headSha }
  return raw.body === undefined ? origin : { ...origin, body: str(raw, 'body', where) }
}

function evalCase(
  raw: unknown,
  index: number,
  baseDir: string,
  targets?: readonly ReviewTarget[],
): EvalCase {
  const where = `cases[${index}]`
  if (!isRecord(raw)) fail(where, 'must be an object')
  const origin = source(raw, where, baseDir)
  if (raw.kind !== 'positive' && raw.kind !== 'negative')
    fail(where, 'kind must be positive or negative')
  const items = Array.isArray(raw.expected)
    ? raw.expected
    : fail(where, 'expected must be an array')
  const parsed = items.map((item, at) => expected(item, `${where}.expected[${at}]`))
  if (raw.kind === 'positive' && parsed.length === 0)
    fail(where, 'a positive case needs an expected finding')
  if (raw.kind === 'negative' && parsed.length > 0)
    fail(where, 'a negative case has no expected findings')
  const expectedSkills = parseExpectedSkills(raw.expectedSkills, where)
  const expectedReads = parseExpectedReads(raw.expectedReads, where)
  const expectedRules = parseExpectedRules(raw.expectedRules, expectedSkills, where)
  const unwantedSkills = parseUnwantedSkills(raw.unwantedSkills, expectedSkills, where)
  const forbiddenFixText = parseForbiddenFixText(raw.forbiddenFixText, where)
  const followUp = parseFollowUp(raw.followUp, where)
  if (followUp.followUp !== undefined && !('fixture' in origin))
    fail(where, 'followUp needs a fixture case, which holds the reviewed tree')
  const targetNames = targets?.map((target) => target.name)
  return {
    id: str(raw, 'id', where),
    ...origin,
    ...(expectedSkills === undefined ? {} : { expectedSkills }),
    ...(expectedReads === undefined ? {} : { expectedReads }),
    ...(expectedRules === undefined ? {} : { expectedRules }),
    ...(unwantedSkills === undefined ? {} : { unwantedSkills }),
    ...(forbiddenFixText === undefined ? {} : { forbiddenFixText }),
    ...parseSelectionTargets(raw.expectedTargets, raw.unwantedTargets, where, targetNames),
    ...parseAnswerable(raw.answerable, where),
    ...followUp,
    ...parseApprovalCheckCase(raw.approvalCheck, where),
    ...parseFocusFields(raw, where, targets),
    ...parseReviewedAt(raw.reviewedAt, where),
    title: str(raw, 'title', where),
    kind: raw.kind,
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    expected: parsed,
  }
}

/** Parses labeled eval cases; ids must be unique. Fixture paths resolve against `baseDir`. */
export function parseEvalCases(
  raw: unknown,
  baseDir = '.',
  targets?: readonly ReviewTarget[],
): EvalCase[] {
  if (!Array.isArray(raw)) throw new ReviewError('Eval cases must be a JSON array.')
  const cases = raw.map((item, index) => evalCase(item, index, baseDir, targets))
  const seen = new Set<string>()
  for (const item of cases) {
    if (seen.has(item.id)) throw new ReviewError(`Duplicate eval case id: ${item.id}`)
    seen.add(item.id)
  }
  return cases
}

/** Cases that exercise one pillar: its positives plus every negative that is not focus-only. */
export function casesForPillar(cases: readonly EvalCase[], pillar: Pillar): EvalCase[] {
  return cases.filter((item) => appliesToPillar(item, pillar))
}
