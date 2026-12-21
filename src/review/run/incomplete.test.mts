import { describe, expect, it } from 'vitest'

import { UNREAD_PATCHES_MAX, reasonLines, reportIncomplete } from './incomplete.mts'
import type { PillarResult } from './types.mts'

const pillar = (name: string, over: Partial<PillarResult> = {}): PillarResult => ({
  pillar: name as PillarResult['pillar'],
  model: 'sonnet',
  skills: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ran: { harness: 'claude', model: 'sonnet', waitedMs: 0 },
  ...over,
})

describe('reportIncomplete', () => {
  it('is empty when no pillar reported truncated input or timed out', () => {
    const friction = [{ kind: 'tool-denied' as const, what: 'a denied command' }]
    expect(reportIncomplete([pillar('rules'), pillar('design', { friction })])).toEqual({})
  })

  it('records a pillar that reported too-large friction, with what it said', () => {
    const friction = [
      { kind: 'too-large' as const, what: 'diff/0007.patch output was cut' },
      { kind: 'other' as const, what: 'unrelated' },
    ]
    expect(reportIncomplete([pillar('correctness', { friction })])).toEqual({
      incomplete: {
        reasons: [
          { pillar: 'correctness', kind: 'too-large', detail: 'diff/0007.patch output was cut' },
        ],
      },
    })
  })

  it('records a pillar that said it did not review every patch, with its reason', () => {
    expect(
      reportIncomplete([pillar('correctness', { unfinished: ['parallel reads failed'] })]),
    ).toEqual({
      incomplete: {
        reasons: [{ pillar: 'correctness', kind: 'unfinished', detail: 'parallel reads failed' }],
      },
    })
  })

  it('records each call that ended on a timeout, one reason apiece', () => {
    const merged = pillar('coverage', {
      timedOut: ['claude failed (timeout)', 'claude failed (timeout)'],
    })
    expect(reportIncomplete([merged]).incomplete?.reasons).toEqual([
      { pillar: 'coverage', kind: 'timeout', detail: 'claude failed (timeout)' },
      { pillar: 'coverage', kind: 'timeout', detail: 'claude failed (timeout)' },
    ])
  })

  it('does not count a pillar that failed for another reason, or whose retry recovered', () => {
    const crashed = pillar('rules', {
      error: 'boom',
      ran: { harness: 'claude', model: 'sonnet', waitedMs: 0, failure: 'crash' },
    })
    expect(reportIncomplete([crashed, pillar('design')])).toEqual({})
  })
})

describe('reasonLines', () => {
  it('is empty for a complete review, even when patches went unread', () => {
    expect(reasonLines(undefined, ['/run/diff/0001.patch'])).toEqual([])
  })

  it('names only the reasons when no patch went unread', () => {
    const reasons = [{ pillar: 'rules' as const, kind: 'too-large' as const, detail: 'cut' }]
    expect(reasonLines({ reasons }, [])).toEqual(['rules too-large: cut'])
  })

  it('names each reason, then a bounded list of the unread patches', () => {
    const patches = Array.from(
      { length: UNREAD_PATCHES_MAX + 5 },
      (_, at) => `/run/diff/${at}.patch`,
    )
    const lines = reasonLines(
      { reasons: [{ pillar: 'rules', kind: 'timeout', detail: 'timed out' }] },
      patches,
    )
    expect(lines[0]).toBe('rules timeout: timed out')
    expect(lines[1]).toContain(`(${UNREAD_PATCHES_MAX} of ${patches.length})`)
    expect(lines[1]).not.toContain(`/run/diff/${UNREAD_PATCHES_MAX}.patch`)
  })
})
