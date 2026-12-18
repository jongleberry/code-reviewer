import { describe, expect, it } from 'vitest'

import { renderFollowUps } from './follow-up-render.mts'
import type { FollowUpReport } from './follow-up-step.mts'

const report: FollowUpReport = {
  limit: 2,
  rounds: 1,
  questions: [
    { round: 1, question: 'Who calls\nit?', paths: ['a.ts', 'b.ts'], answered: true, costUsd: 0.2 },
    {
      round: 1,
      question: 'Is it locked?',
      paths: ['c.ts'],
      answered: false,
      error: 'boom',
      costUsd: null,
    },
  ],
  costUsd: 0.2,
  usage: null,
}

describe('renderFollowUps', () => {
  it('prints nothing for a review that has no follow-up report', () => {
    expect(renderFollowUps(undefined)).toEqual([])
  })

  it('says the rounds are switched off', () => {
    expect(renderFollowUps({ ...report, limit: 0, rounds: 0, questions: [] })).toEqual([
      '### Follow-up rounds\n\nSwitched off.',
    ])
  })

  it('lists the rounds that ran, each question with its paths and answer state, and the cost', () => {
    const [section] = renderFollowUps(report)
    expect(section).toContain('Ran 1 of at most 2 rounds, 2 questions to subagents, cost $0.20.')
    expect(section).toContain('- Round 1: Who calls it? (`a.ts`, `b.ts`) — answered')
    expect(section).toContain('- Round 1: Is it locked? (`c.ts`) — no answer: boom')
  })

  it('labels a cost that leaves out an unpriced question', () => {
    const [section] = renderFollowUps({ ...report, partialCost: true })
    expect(section).toContain('cost $0.20 (partial).')
  })

  it('uses the singular and says when the cost is unknown', () => {
    const [section] = renderFollowUps({
      ...report,
      limit: 1,
      questions: [report.questions[0] as FollowUpReport['questions'][number]],
      costUsd: null,
    })
    expect(section).toContain('Ran 1 of at most 1 round, 1 question to subagents, cost unknown.')
  })
})
