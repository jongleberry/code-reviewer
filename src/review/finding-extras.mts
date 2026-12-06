import { MAX_ANSWERS, readAnswer, type Answer } from './answers.mts'
import { DEPENDENCY_KINDS, DEPENDENCY_STATES, type Dependency } from './dependency.mts'
import { readImpact, type Impact } from './impact.mts'
import { FLAG_ACTIONS, FLAG_KINDS, type Flag } from './flag.mts'
import { REVIEW_ID_RE } from './markers.mts'
import { ASK_OF, type Question } from './question.mts'
import { parseRaisedBy } from './raised-by.mts'
import { isRecord, oneOf, ReviewError, text, type Finding } from './finding.mts'

type Json = Record<string, unknown>

const MAX_NOTES = 10
const MAX_NOTE_CHARS = 600

/** The optional per-review id the post step marks its review with, and the hash of the description it read, validated. */
export function parseIds(raw: Json): { reviewId?: string; descriptionHash?: string } {
  const { reviewId, descriptionHash } = raw
  if (reviewId !== undefined && (typeof reviewId !== 'string' || !REVIEW_ID_RE.test(reviewId))) {
    throw new ReviewError('reviewId must be 8 to 64 letters, digits, "-" or "_".')
  }
  if (
    descriptionHash !== undefined &&
    (typeof descriptionHash !== 'string' || !/^[0-9a-f]{64}$/u.test(descriptionHash))
  ) {
    throw new ReviewError('descriptionHash must be 64 lowercase hex digits.')
  }
  return {
    ...(reviewId === undefined ? {} : { reviewId }),
    ...(descriptionHash === undefined ? {} : { descriptionHash }),
  }
}

export function parseQuestion(raw: unknown, index: number): Question {
  const where = `questions[${index}]`
  if (!isRecord(raw)) throw new ReviewError(`${where} must be an object.`)
  return {
    question: text(raw, 'question', where).trim(),
    askOf: oneOf(ASK_OF, raw.askOf, `${where}.askOf`),
    why: text(raw, 'why', where).trim(),
  }
}

/** The optional credit to another reviewer's open thread, validated. */
export function parseCredit(record: Json, where: string): Pick<Finding, 'raisedBy'> {
  const raisedBy = parseRaisedBy(record, where)
  return raisedBy === undefined ? {} : { raisedBy }
}

const MAX_CHECKS = 20
const MAX_CHECK_CHARS = 40

/** The static checks the repository runs that the reviewer did not read: tool names, bounded, absent when none. */
export function parseChecks(raw: unknown): { checks?: string[] } {
  if (raw === undefined) return {}
  if (!Array.isArray(raw)) throw new ReviewError('checks must be an array.')
  const checks = raw.slice(0, MAX_CHECKS).map((entry: unknown, index) => {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new ReviewError(`checks[${index}] must be a non-empty string.`)
    }
    return entry.trim().slice(0, MAX_CHECK_CHARS)
  })
  return checks.length === 0 ? {} : { checks }
}

/** The informational notes of a `review.json`: bounded, trimmed, never empty strings. */
export function parseNotes(raw: unknown): string[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new ReviewError('notes must be an array.')
  return raw.slice(0, MAX_NOTES).map((entry: unknown, index) => {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new ReviewError(`notes[${index}] must be a non-empty string.`)
    }
    return entry.trim().slice(0, MAX_NOTE_CHARS)
  })
}

export function parseDependency(raw: unknown, index: number): Dependency {
  const where = `dependencies[${index}]`
  if (!isRecord(raw)) throw new ReviewError(`${where} must be an object.`)
  return {
    on: text(raw, 'on', where).trim(),
    kind: oneOf(DEPENDENCY_KINDS, raw.kind, `${where}.kind`),
    state: oneOf(DEPENDENCY_STATES, raw.state, `${where}.state`),
    why: text(raw, 'why', where).trim(),
  }
}

/** The optional one-line recommendation for a change that fixes a regression. */
export function parseRegressionPrevent(raw: unknown): { regressionPrevent?: string } {
  if (raw === undefined) return {}
  if (typeof raw !== 'string') throw new ReviewError('regressionPrevent must be a string.')
  const line = raw.replace(/\s+/gu, ' ').trim()
  return line === '' ? {} : { regressionPrevent: line }
}

/** The optional proposal to split a large change that mixes mechanical and other changes. */
export function parseSplitProposal(raw: unknown): { splitProposal?: string } {
  if (raw === undefined) return {}
  if (typeof raw !== 'string') throw new ReviewError('splitProposal must be a string.')
  const text = raw.replace(/\s+/gu, ' ').trim()
  return text === '' ? {} : { splitProposal: text }
}

/** The optional impact of a hand-written input: a kind of change, with a one-line basis. */
export function parseImpact(raw: unknown): { impact?: Impact } {
  if (raw === undefined) return {}
  const impact = readImpact(raw)
  if (impact === undefined)
    throw new ReviewError('impact must be { kind, basis? } with a known kind.')
  return { impact }
}

/** The review-level advice the verifier may add; each part is optional and never part of the verdict. */
export function parseAdvice(raw: Record<string, unknown>): {
  regressionPrevent?: string
  splitProposal?: string
  impact?: Impact
} {
  return {
    ...parseRegressionPrevent(raw.regressionPrevent),
    ...parseSplitProposal(raw.splitProposal),
    ...parseImpact(raw.impact),
  }
}

/** The optional one-line prevention note: whitespace collapsed, absent when blank. */
export function parsePrevent(record: Json, where: string): Pick<Finding, 'prevent'> {
  if (record.prevent === undefined) return {}
  if (typeof record.prevent !== 'string') {
    throw new ReviewError(`${where}.prevent must be a string.`)
  }
  const prevent = record.prevent.replace(/\s+/gu, ' ').trim()
  return prevent === '' ? {} : { prevent }
}

/**
 * The optional exact replacement of the commented lines. Indentation is kept; one trailing newline
 * is dropped. Absent when blank, because a blank replacement is indistinguishable from none.
 */
export function parseSuggestion(record: Json, where: string): Pick<Finding, 'suggestion'> {
  if (record.suggestion === undefined) return {}
  if (typeof record.suggestion !== 'string') {
    throw new ReviewError(`${where}.suggestion must be a string.`)
  }
  const suggestion = record.suggestion.replace(/\r\n/gu, '\n').replace(/\n$/u, '')
  return suggestion.trim() === '' ? {} : { suggestion }
}

/** The optional fixer-only detail: trimmed, absent when blank. */
export function parseFix(record: Json, where: string): Pick<Finding, 'fix'> {
  if (record.fix === undefined) return {}
  if (typeof record.fix !== 'string') throw new ReviewError(`${where}.fix must be a string.`)
  const fix = record.fix.trim()
  return fix === '' ? {} : { fix }
}

/** The optional answers to other reviewers' threads; a malformed entry fails the input. */
export function parseAnswers(raw: unknown): { answers?: Answer[] } {
  if (raw === undefined) return {}
  if (!Array.isArray(raw)) throw new ReviewError('answers must be an array.')
  const answers = raw.slice(0, MAX_ANSWERS).map((entry: unknown, index) => {
    const why: string[] = []
    const answer = readAnswer(entry, why)
    if (answer === undefined)
      throw new ReviewError(`answers[${index}] is invalid: ${why.join(', ')}.`)
    return answer
  })
  answers.forEach((answer, index) => {
    if (answers.findIndex((other) => other.thread === answer.thread) !== index)
      throw new ReviewError(`answers[${index}] repeats thread ${answer.thread}.`)
  })
  return answers.length === 0 ? {} : { answers }
}

/** The optional pre-existing mark: only `true` is kept; `false` is the same as absent. */
export function parsePreExisting(record: Json, where: string): Pick<Finding, 'preExisting'> {
  if (record.preExisting === undefined || record.preExisting === false) return {}
  if (record.preExisting !== true) throw new ReviewError(`${where}.preExisting must be a boolean.`)
  return { preExisting: true }
}

export function parseFlag(raw: unknown, index: number): Flag {
  const where = `flags[${index}]`
  if (!isRecord(raw)) throw new ReviewError(`${where} must be an object.`)
  const at = typeof raw.where === 'string' ? raw.where.trim() : ''
  return {
    kind: oneOf(FLAG_KINDS, raw.kind, `${where}.kind`),
    ...(raw.action === undefined
      ? {}
      : { action: oneOf(FLAG_ACTIONS, raw.action, `${where}.action`) }),
    concern: text(raw, 'concern', where).trim(),
    ...(at === '' ? {} : { where: at }),
  }
}
