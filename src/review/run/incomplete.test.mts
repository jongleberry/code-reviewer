import { describe, expect, it } from 'vitest'

import { reportIncomplete } from './incomplete.mts'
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
  it('is empty when no pillar had a gap', () => {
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

  it('records cut input the transcript shows, without any friction', () => {
    expect(
      reportIncomplete([pillar('rules', { cutInput: ['`cat diff/*.patch` was cut'] })]),
    ).toEqual({
      incomplete: {
        reasons: [{ pillar: 'rules', kind: 'too-large', detail: '`cat diff/*.patch` was cut' }],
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

  it('records a pillar that never answered, but not the guard', () => {
    const failed = (name: string) => pillar(name, { error: 'boom', noAnswer: ['boom'] })
    expect(reportIncomplete([failed('rules'), failed('guard'), pillar('design')])).toEqual({
      incomplete: { reasons: [{ pillar: 'rules', kind: 'no-answer', detail: 'boom' }] },
    })
  })
})
