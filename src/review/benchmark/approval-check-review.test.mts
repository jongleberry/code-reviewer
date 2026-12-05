import { describe, expect, it } from 'vitest'

import { parseStartingReview } from './approval-check-review.mts'
import { PILLARS } from '../pillar-name.mts'

const FINDING = { pillar: 'rules', severity: 'low', title: 'T', body: 'B' }

describe('parseStartingReview', () => {
  it('defaults to a quiet review with every built-in pillar run', () => {
    expect(parseStartingReview({}, 'c')).toEqual({
      findings: [],
      dropped: [],
      ran: [...PILLARS],
      skipped: [],
    })
  })

  it('reads the verified findings with their optional location and text fields', () => {
    const full = {
      ...FINDING,
      path: 'a.ts',
      line: 4,
      startLine: 2,
      side: 'LEFT',
      preExisting: true,
      fix: 'f',
      suggestion: 's',
      prevent: 'p',
    }
    const parsed = parseStartingReview({ findings: [full, FINDING] }, 'c')
    expect(parsed.findings).toEqual([full, FINDING])
  })

  it('reads the dropped findings with the verifier reason, the pillars that ran and the skipped ones', () => {
    const parsed = parseStartingReview(
      {
        dropped: [{ finding: FINDING, reason: 'Speculative.' }],
        ran: ['rules', 'design'],
        skipped: [{ pillar: 'history', reason: 'No reverts found.' }],
      },
      'c',
    )
    expect(parsed).toEqual({
      findings: [],
      dropped: [{ finding: FINDING, reason: 'Speculative.' }],
      ran: ['rules', 'design'],
      skipped: [{ pillar: 'history', reason: 'No reverts found.' }],
    })
  })

  it.each([
    ['findings that are not a list', { findings: 'x' }, 'c.findings: must be an array'],
    ['a finding that is not an object', { findings: ['x'] }, 'c.findings[0]: must be an object'],
    ['an unknown pillar', { findings: [{ ...FINDING, pillar: 'x' }] }, 'pillar must be a built-in'],
    ['an unknown severity', { findings: [{ ...FINDING, severity: 'x' }] }, 'severity is not known'],
    ['a finding without a title', { findings: [{ ...FINDING, title: '' }] }, 'title must be a non'],
    ['a text field that is not text', { findings: [{ ...FINDING, fix: 4 }] }, 'fix must be a non'],
    ['a line that is not positive', { findings: [{ ...FINDING, line: 0 }] }, 'line must be a pos'],
    [
      'a preExisting flag that is not true',
      { findings: [{ ...FINDING, preExisting: false }] },
      'preExisting must be true',
    ],
    ['an unknown side', { findings: [{ ...FINDING, side: 'UP' }] }, 'side must be LEFT or RIGHT'],
    [
      'a dropped entry that is not an object',
      { dropped: ['x'] },
      'c.dropped[0]: must be an object',
    ],
    [
      'a dropped entry without a reason',
      { dropped: [{ finding: FINDING }] },
      'reason must be a non-empty string',
    ],
    ['an unknown pillar that ran', { ran: ['x'] }, 'c.ran: pillar must be a built-in'],
    [
      'a skipped entry that is not an object',
      { skipped: ['x'] },
      'c.skipped[0]: must be an object',
    ],
    [
      'a skipped entry without a reason',
      { skipped: [{ pillar: 'rules' }] },
      'reason must be a non',
    ],
  ])('refuses %s', (_name, raw, message) => {
    expect(() => parseStartingReview(raw, 'c')).toThrow(message)
  })
})
