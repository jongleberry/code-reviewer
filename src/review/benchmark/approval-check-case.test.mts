import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { parseApprovalCheckCase } from './approval-check-case.mts'
import { parseEvalCases } from './cases.mts'

const casesFile = fileURLToPath(new URL('../../../benchmarks/review/cases.json', import.meta.url))

const START = { pullRequestSummary: 'Moves it.', summary: 'Nothing found.' }

describe('parseApprovalCheckCase', () => {
  it('is absent for a case that sets no approvalCheck', () => {
    expect(parseApprovalCheckCase(undefined, 'c')).toEqual({})
  })

  it('reads the starting review and the unwanted claims as expected rules findings', () => {
    const parsed = parseApprovalCheckCase(
      {
        ...START,
        unwanted: [{ claim: 'Imports are unsorted.', path: 'a.rs' }, { claim: 'Other.' }],
      },
      'c',
    )
    expect(parsed.approvalCheck?.unwanted).toEqual([
      {
        pillar: 'rules',
        severity: 'high',
        path: 'a.rs',
        lines: null,
        claim: 'Imports are unsorted.',
      },
      { pillar: 'rules', severity: 'high', path: null, lines: null, claim: 'Other.' },
    ])
    expect(parsed.approvalCheck).toMatchObject(START)
  })

  it.each([
    ['not an object', 'x', 'c.approvalCheck: must be an object'],
    ['no unwanted claim', { ...START, unwanted: [] }, 'unwanted must list at least one claim'],
    [
      'a claim that is not an object',
      { ...START, unwanted: ['x'] },
      'unwanted[0]: must be an object',
    ],
    [
      'a claim without text',
      { ...START, unwanted: [{ claim: ' ' }] },
      'claim must be a non-empty string',
    ],
    [
      'no summary',
      { pullRequestSummary: 'x', unwanted: [{ claim: 'c' }] },
      'summary must be a non-empty string',
    ],
  ])('refuses %s', (_name, raw, message) => {
    expect(() => parseApprovalCheckCase(raw, 'c')).toThrow(message)
  })
})

describe('the approval-check case in cases.json', () => {
  it('is the no-mistakes #5011 negative with its unwanted rustfmt claim', () => {
    const cases = parseEvalCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown, '.')
    const item = cases.find((entry) => entry.id === 'no-mistakes-5011-a83ae79')
    expect(item).toMatchObject({ kind: 'negative', expected: [], pr: 5011 })
    expect(item?.approvalCheck?.unwanted[0]?.claim).toContain('rustfmt')
  })
})
