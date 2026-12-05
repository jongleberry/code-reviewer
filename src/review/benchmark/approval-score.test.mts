import { describe, expect, it } from 'vitest'

import type { ApprovalCheck } from '../run/approval-check.mts'
import { renderApprovalSummary, tallyCase, type Attempt } from './approval-score.mts'

const FINDING = { pillar: 'rules', severity: 'high', title: 'T', body: 'B' } as const

const attempt = (
  extra: Partial<ApprovalCheck>,
  raised?: boolean[],
  found: boolean[] = [],
): Attempt => ({
  inputs: 'i',
  check: {
    model: 'sonnet',
    outcome: 'upheld',
    verdictBefore: 'Approve',
    verdictAfter: 'Approve',
    note: '',
    findings: [],
    questions: [],
    usage: null,
    ...extra,
  },
  ...(raised === undefined ? {} : { graded: { judge: 'opus', inputs: 'g', raised, found } }),
})

describe('tallyCase', () => {
  const attempts: Array<Attempt | null> = [
    attempt({}, [false]),
    attempt({ findings: [FINDING], outcome: 'changed', verdictAfter: 'Comment' }, [true]),
    attempt({ findings: [FINDING], questions: [{ question: 'q', askOf: 'author', why: 'w' }] }, [
      false,
    ]),
    attempt({}),
    attempt({ outcome: 'failed' }),
    { error: 'crashed' },
    null,
  ]
  const tally = tallyCase('c', attempts, 0)

  it('counts only a judged attempt that raised an unwanted claim as unwanted', () => {
    expect(tally).toMatchObject({ attempts: 7, unwanted: 1, ungraded: 1 })
  })

  it('keeps a failed check, a crash and a missing attempt out of the finished count', () => {
    expect(tally.failed).toBe(3)
  })

  it('totals what finished attempts added and the verdicts they would give', () => {
    expect(tally).toMatchObject({
      findings: 2,
      questions: 1,
      verdicts: { Approve: 3, Comment: 1 },
    })
  })
})

describe('tallyCase with an expected claim', () => {
  const attempts: Array<Attempt | null> = [
    attempt({}, [], [true]),
    attempt({ findings: [FINDING] }, [], [false]),
    attempt({ findings: [FINDING] }, [], [true, true]),
    attempt({}),
    attempt({}, [], [true]),
  ]

  it('counts a judged attempt as found only when every expected claim is raised', () => {
    expect(tallyCase('c', attempts, 1)).toMatchObject({ found: 2, expecting: 1, ungraded: 2 })
  })

  it('leaves a grade made for a different number of expected claims ungraded, not found', () => {
    expect(tallyCase('c', [attempt({}, [], [true])], 2)).toMatchObject({ found: 0, ungraded: 1 })
  })

  it('leaves a grade saved before expected claims were judged ungraded, not a crash', () => {
    const old: Attempt = attempt({}, [false])
    if ('error' in old || old.graded === undefined) throw new Error('fixture')
    delete old.graded.found
    expect(tallyCase('c', [old], 1)).toMatchObject({ found: 0, ungraded: 1 })
  })

  it('counts nothing as found for a case that expects no claim', () => {
    expect(tallyCase('c', [attempt({}, [], [])], 0).found).toBe(0)
  })
})

describe('renderApprovalSummary', () => {
  it('shows each case row and the usage by model', () => {
    const usage = {
      costUsd: 0.42,
      turns: 1,
      durationMs: 1,
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      byModel: {
        sonnet: {
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: null,
          cacheCreationTokens: null,
          costUsd: 0.42,
        },
      },
    }
    const all = [attempt({ usage }, [false]), attempt({ findings: [FINDING] }, [true])]
    const text = renderApprovalSummary([tallyCase('c', all, 0)], 'sonnet', all)
    expect(text).toContain('| c | - | 1 of 2 | 0 | 1 | 0 | Approve 2 |')
    expect(text).toContain('| approval check | - | sonnet | 1 of 1 of 2 |')
    expect(text).toContain('$0.42')
  })

  it('shows how many attempts added the expected finding, and which were not graded', () => {
    const all = [
      attempt({}, [], [false]),
      attempt({ findings: [FINDING] }, [], [true]),
      attempt({}),
    ]
    const text = renderApprovalSummary([tallyCase('c', all, 1)], 'sonnet', all)
    expect(text).toContain(
      '| c | 1 of 3 (1 not graded) | 0 of 3 (1 not graded) | 0 | 1 | 0 | Approve 3 |',
    )
  })
})
