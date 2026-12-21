import { describe, expect, it } from 'vitest'

import { cutOffSteps, reportIncomplete } from './incomplete.mts'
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

describe('reportIncomplete with a completion pass', () => {
  const timedOut = pillar('rules', { timedOut: ['claude failed (timeout)'] })
  const outcome = { recovered: [], added: [], unread: [] }

  it('keeps every reason when the pass recovered nothing', () => {
    expect(reportIncomplete([timedOut], outcome).incomplete).toEqual({
      reasons: [{ pillar: 'rules', kind: 'timeout', detail: 'claude failed (timeout)' }],
    })
  })

  it('moves the reasons of a recovered pillar to recovered, with their text', () => {
    const design = pillar('design', { friction: [{ kind: 'too-large', what: 'a.ts cut' }] })
    expect(
      reportIncomplete([timedOut, design], { ...outcome, recovered: ['rules'] }).incomplete,
    ).toEqual({
      reasons: [{ pillar: 'design', kind: 'too-large', detail: 'a.ts cut' }],
      recovered: [{ pillar: 'rules', kind: 'timeout', detail: 'claude failed (timeout)' }],
    })
  })

  it('reports a recovered cut-off with no reason left, so the loop can journal it', () => {
    expect(reportIncomplete([timedOut], { ...outcome, recovered: ['rules'] })).toEqual({
      incomplete: {
        reasons: [],
        recovered: [{ pillar: 'rules', kind: 'timeout', detail: 'claude failed (timeout)' }],
      },
    })
  })

  it('adds what the pass itself ran into, and the files still unread', () => {
    const added = [{ pillar: 'rules', kind: 'timeout' as const, detail: 'completion run: x' }]
    expect(
      reportIncomplete([timedOut], { ...outcome, added, unread: ['src/a.ts'] }).incomplete,
    ).toEqual({
      reasons: [{ pillar: 'rules', kind: 'timeout', detail: 'claude failed (timeout)' }, ...added],
      unread: ['src/a.ts'],
    })
  })

  it('is empty when nothing was cut off, whatever the outcome says', () => {
    expect(reportIncomplete([pillar('rules')], outcome)).toEqual({})
  })
})

describe('cutOffSteps', () => {
  it('names each step that is still cut off once, and none that was recovered', () => {
    const outcome = { recovered: ['design'], added: [], unread: [] }
    const cut = [pillar('rules', { timedOut: ['a', 'b'] }), pillar('design', { timedOut: ['c'] })]
    expect(cutOffSteps(cut, outcome)).toEqual(['rules'])
    expect(cutOffSteps([pillar('rules')], outcome)).toEqual([])
  })
})
