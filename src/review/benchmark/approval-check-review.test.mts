import { describe, expect, it } from 'vitest'

import { PILLARS } from '../pillar-name.mts'
import { parseStartingReview } from './approval-check-review.mts'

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

  it('reads the verified findings as a live review parses them, keeping preExisting', () => {
    const full = { ...FINDING, path: 'a.ts', line: 4, side: 'LEFT', fix: 'f', preExisting: true }
    expect(parseStartingReview({ findings: [full, FINDING] }, 'c').findings).toEqual([
      full,
      FINDING,
    ])
  })

  it('reads the dropped findings with the verifier reason, the pillars that ran and the skipped ones', () => {
    expect(
      parseStartingReview(
        {
          dropped: [{ finding: FINDING, reason: 'Speculative.' }],
          ran: ['rules', 'design'],
          skipped: [{ pillar: 'history', reason: 'No reverts found.' }],
        },
        'c',
      ),
    ).toEqual({
      findings: [],
      dropped: [{ finding: FINDING, reason: 'Speculative.' }],
      ran: ['rules', 'design'],
      skipped: [{ pillar: 'history', reason: 'No reverts found.' }],
    })
  })

  it.each([
    ['findings that are not a list', { findings: 'x' }, 'findings must be an array'],
    ['a null list of pillars that ran', { ran: null }, 'c.ran must be an array'],
    ['a finding that is not an object', { findings: ['x'] }, 'c.findings[0] must be an object'],
    [
      'an unknown severity',
      { findings: [{ ...FINDING, severity: 'x' }] },
      'severity must be one of',
    ],
    ['a dropped entry that is not an object', { dropped: ['x'] }, 'c.dropped[0] must be an object'],
    [
      'a dropped entry without a reason',
      { dropped: [{ finding: FINDING }] },
      'c.dropped[0].reason must be a non-empty string',
    ],
    [
      'a dropped finding that is malformed',
      { dropped: [{ finding: 'x', reason: 'r' }] },
      'dropped[0].finding',
    ],
    ['an unknown pillar that ran', { ran: ['x'] }, 'c.ran: pillar must be a built-in'],
    ['a skipped entry that is not an object', { skipped: ['x'] }, 'skipped[0] must be an object'],
  ])('refuses %s', (_name, raw, message) => {
    expect(() => parseStartingReview(raw, 'c')).toThrow(message)
  })
})
