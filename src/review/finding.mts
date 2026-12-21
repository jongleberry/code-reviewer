import type { ReviewSide } from '../review-payload/index.mts'
import type { Flag } from './flag.mts'
import type { Question } from './question.mts'
import { deriveVerdict, VERDICTS } from './render.mts'
import type { Dependency } from './dependency.mts'
import type { Impact } from './impact.mts'
import type { Answer } from './answers.mts'
import { parseFocus, type FocusAnswer } from './focus.mts'
import {
  parseAdvice,
  parseFlag,
  parseIds,
  parseQuestion,
  parseDependency,
  parseFix,
  parseSuggestion,
  parseNotes,
  parseChecks,
  parseCredit,
  parsePrevent,
  parsePreExisting,
  parseAnswers,
} from './finding-extras.mts'
import { parseUnread } from './finding-unread.mts'
import { PILLARS, pillarOf, type Pillar } from './pillar-name.mts'
import { parseLocation } from './finding-location.mts'
import type { RaisedBy } from './raised-by.mts'

export const SEVERITIES = ['blocking', 'high', 'medium', 'low'] as const
export type Severity = (typeof SEVERITIES)[number]

export const EFFORTS = ['low', 'medium', 'high'] as const
export type Effort = (typeof EFFORTS)[number]
export const DEFAULT_EFFORT: Effort = 'high'

/** A pillar that did not run, with why. */
export type SkippedPillar = { pillar: Pillar; reason: string }

export type Finding = {
  pillar: Pillar
  severity: Severity
  title: string
  body: string
  path?: string
  line?: number
  side?: ReviewSide
  startLine?: number
  /** What only whoever fixes this needs: exact steps, files, commands, reproduction. Posted collapsed. */
  fix?: string
  /** Exact replacement text for the commented lines, no fence; posted as a suggestion block on an inline comment only. */
  suggestion?: string
  /** One line naming a mechanical check (lint rule, type, test, CI guard) that would stop this class of mistake. */
  prevent?: string
  /** Another reviewer's open thread that raised the same problem; credited and linked when posted. */
  raisedBy?: RaisedBy
  /** The defect is on the base branch and this pull request neither introduced it nor made it reachable; an FYI that never changes the verdict. */
  preExisting?: true
}

export type ReviewInput = {
  /** Names this one produced review, never derived from content; each posted part carries it as a hidden marker so `post` skips a review already on the pull request. Absent in older files. */
  reviewId?: string
  /** Hash of the title and description the review read; the header records it so a later request can tell the description changed. Absent in older files. */
  descriptionHash?: string | undefined
  effort: Effort
  summary: string
  skipped: SkippedPillar[]
  findings: Finding[]
  questions: Question[]
  /** Concerns only a person can settle; absent when there are none. They never change the verdict. */
  flags?: Flag[]
  /** Informational notes about the pull request itself; they never change the verdict. */
  notes?: string[]
  /** What this pull request needs first; informational, never part of the verdict. */
  dependencies?: Dependency[]
  /** One line, for a pull request that fixes a regression: the rule or test that would have caught it. */
  regressionPrevent?: string
  /** For a large change with a mechanical part: what to move into its own pull request. Never part of the verdict. */
  splitProposal?: string
  /** The verifier's judgment of the change's kind; shown in the class line, never part of the verdict. */
  impact?: Impact
  /** Replies to other reviewers' open threads whose notes the code does not bear out. */
  answers?: Answer[]
  /** What the step that checks the requester's focus points found for each; informational, never part of the verdict. */
  focus?: FocusAnswer[]
  /** The static checks (ast-grep, oxlint, ...) the repository runs, by tool name. The reviewer did not read their rules and does not report what they catch. Never part of the verdict. */
  checks?: string[]
  /** Changed files the review could not read after the completion pass: the body names them. Never part of the verdict. */
  unread?: string[]
  /** The count of unread files when `unread` was cut to its bound. */
  unreadTotal?: number
  /** Steps that were cut off and not re-read, when no file is named as unread. */
  cutOff?: string[]
}

export class ReviewError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ReviewError'
  }
}

type Json = Record<string, unknown>

export function isRecord(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function oneOf<T extends string>(values: readonly T[], value: unknown, field: string): T {
  const found = values.find((candidate) => candidate === value)
  if (found === undefined) {
    throw new ReviewError(`${field} must be one of ${values.join(', ')}.`)
  }
  return found
}

export function text(record: Json, field: string, where: string): string {
  const value = record[field]
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ReviewError(`${where}.${field} must be a non-empty string.`)
  }
  return value
}

function parsePillarName(raw: unknown, where: string): Pillar {
  const pillar = pillarOf(raw)
  if (pillar === undefined) {
    throw new ReviewError(`${where} must be one of ${PILLARS.join(', ')} or a configured pillar.`)
  }
  return pillar
}

/** Reads one finding; `where` names it in an error. */
export function parseFinding(raw: unknown, where: string): Finding {
  if (!isRecord(raw)) throw new ReviewError(`${where} must be an object.`)
  return {
    pillar: parsePillarName(raw.pillar, `${where}.pillar`),
    severity: oneOf(SEVERITIES, raw.severity, `${where}.severity`),
    title: text(raw, 'title', where).trim(),
    body: text(raw, 'body', where).trim(),
    ...parseLocation(raw, where),
    ...parseFix(raw, where),
    ...parseSuggestion(raw, where),
    ...parsePrevent(raw, where),
    ...parsePreExisting(raw, where),
    ...parseCredit(raw, where),
  }
}

export function parseSkipped(raw: unknown, index: number): SkippedPillar {
  const where = `skipped[${index}]`
  if (!isRecord(raw)) throw new ReviewError(`${where} must be an object.`)
  return {
    pillar: parsePillarName(raw.pillar, `${where}.pillar`),
    reason: text(raw, 'reason', where),
  }
}

export function list(record: Json, field: string): unknown[] {
  const value = record[field] ?? []
  if (!Array.isArray(value)) throw new ReviewError(`${field} must be an array.`)
  return value
}

/**
 * Validates the verifier's collected findings and questions; malformed input fails closed. An
 * optional `verdict` must equal the one the findings and questions give.
 */
export function parseReviewInput(raw: unknown): ReviewInput {
  if (!isRecord(raw)) throw new ReviewError('Input must be a JSON object.')
  const notes = parseNotes(raw.notes)
  const dependencies = list(raw, 'dependencies').slice(0, 15).map(parseDependency)
  const flags = list(raw, 'flags').map(parseFlag)
  const review: ReviewInput = {
    effort: raw.effort === undefined ? DEFAULT_EFFORT : oneOf(EFFORTS, raw.effort, 'effort'),
    summary: typeof raw.summary === 'string' ? raw.summary.trim() : '',
    skipped: list(raw, 'skipped').map(parseSkipped),
    findings: list(raw, 'findings').map((item, index) => parseFinding(item, `findings[${index}]`)),
    questions: list(raw, 'questions').map(parseQuestion),
    ...(flags.length === 0 ? {} : { flags }),
    ...(notes.length === 0 ? {} : { notes }),
    ...(dependencies.length === 0 ? {} : { dependencies }),
    ...parseChecks(raw.checks),
    ...parseUnread(raw),
    ...parseIds(raw),
    ...parseAdvice(raw),
    ...parseAnswers(raw.answers),
    ...parseFocus(raw.focus),
  }
  if (raw.verdict !== undefined) {
    const given = oneOf(VERDICTS, raw.verdict, 'verdict')
    const derived = deriveVerdict(review.findings, review.questions)
    const mismatch = `verdict ${given} does not match the findings and questions (${derived})`
    if (given !== derived) throw new ReviewError(`${mismatch}; remove it to recompute.`)
  }
  return review
}
