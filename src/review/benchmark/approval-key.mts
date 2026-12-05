import { createHash } from 'node:crypto'

import type { ExpectedFinding } from './cases.mts'

export const hash = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')

/**
 * What a saved grade was made for: the claims, the findings the check added and the judge. A grade
 * counts only while this key equals the one it was saved with, so the grading step and `--record`
 * share one definition.
 */
export const gradeKey = (
  claims: { unwanted: ExpectedFinding[]; expected: ExpectedFinding[] },
  findings: unknown,
  judge: string,
): string => hash({ unwanted: claims.unwanted, expected: claims.expected, findings, judge })
