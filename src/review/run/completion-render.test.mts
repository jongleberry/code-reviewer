import { describe, expect, it } from 'vitest'

import { renderCompletion } from './completion-render.mts'
import { NOT_CUT_OFF, type CompletionReport } from './completion-step.mts'

const ran: CompletionReport = {
  ran: true,
  pillars: ['rules'],
  covered: ['src/a.ts'],
  leftOut: [],
  failed: [],
  recovered: ['rules'],
  added: [],
  unread: [],
  subagents: 1,
  costUsd: 0.25,
}

describe('renderCompletion', () => {
  it('says nothing without a record or when no pillar was cut off', () => {
    expect(renderCompletion(undefined)).toEqual([])
    expect(renderCompletion({ ...ran, ran: false, reason: NOT_CUT_OFF })).toEqual([])
  })

  it('says why the pass did not run and what stayed unread', () => {
    const [section] = renderCompletion({
      ...ran,
      ran: false,
      reason: 'switched off',
      unread: ['src/a.ts'],
    })
    expect(section).toBe('### Completion pass\n\nDid not run: switched off.\nNot read: `src/a.ts`.')
    expect(renderCompletion({ ...ran, ran: false, reason: 'switched off', unread: [] })[0]).toBe(
      '### Completion pass\n\nDid not run: switched off.',
    )
  })

  it('lists what it recovered, its cost and what stayed unread', () => {
    const [section] = renderCompletion({
      ...ran,
      recovered: [],
      unread: ['src/b.ts'],
      subagents: 2,
    })
    expect(section).toContain('Ran 2 subagents for rules, cost $0.25.')
    expect(section).toContain('Recovered: none.')
    expect(section).toContain('Not read: `src/b.ts`.')
    expect(renderCompletion(ran)[0]).toContain('Recovered: rules.')
    expect(renderCompletion(ran)[0]).not.toContain('Not read')
  })

  it('labels a partial or unknown cost', () => {
    expect(renderCompletion({ ...ran, partialCost: true })[0]).toContain('$0.25 (partial)')
    expect(renderCompletion({ ...ran, costUsd: null })[0]).toContain('cost unknown')
  })
})
