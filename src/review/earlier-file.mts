import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { parseReviewInput, type Finding } from './finding.mts'
import type { PushKind } from './push-types.mts'
import type { Question } from './question.mts'
import type { Write } from './write-diff.mts'

/**
 * This machine's whole review of an earlier head that was never posted: its findings and questions,
 * as its `review.json` saved them.
 */
export type EarlierReview = {
  sha: string
  /** The earlier review's run directory, where its saved evidence is. */
  runDir: string
  verdict: string | null
  findings: Finding[]
  questions: Question[]
}

/**
 * `earlier.json`, written by `prepare` when this machine holds an unposted review of an earlier
 * head. With no posted review, git must classify the push since it. A light push only merged the base or rewrote history
 * around the same change; a `substantive` one changed the code, so the verifier re-checks each
 * finding against the head. Without a checkout the push cannot be classified: with no posted review nothing is carried, and with one the review is carried with no push kind.
 */
export type EarlierFile = EarlierReview & {
  /** What git made of the push from the earlier review's head to this one; null when it could not be classified. */
  push: PushKind | null
  /** The pull request's posted review, when this unposted review is a later one; absent when none was posted. */
  postedSha?: string
}

const EARLIER_FILE = 'earlier.json'

export function clearEarlier(out: string): void {
  rmSync(join(out, EARLIER_FILE), { force: true })
}

export function writeEarlier(out: string, file: EarlierFile, write: Write): void {
  write(join(out, EARLIER_FILE), `${JSON.stringify(file, null, 2)}\n`)
}

/** Reads `earlier.json`; undefined when `prepare` found no unposted review to build on. */
export function readEarlierFile(out: string): EarlierFile | undefined {
  const path = join(out, EARLIER_FILE)
  if (!existsSync(path)) return undefined
  const raw = JSON.parse(readFileSync(path, 'utf8')) as EarlierFile
  const { findings, questions } = parseReviewInput({
    findings: raw.findings,
    questions: raw.questions,
  })
  return { ...raw, findings, questions }
}
