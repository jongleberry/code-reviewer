import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { parseApprovalCheckCase } from './approval-check-case.mts'
import { parseEvalCases } from './cases.mts'

const casesFile = fileURLToPath(new URL('../../../benchmarks/review/cases.json', import.meta.url))

const START = { pullRequestSummary: 'Moves it.', summary: 'Nothing found.' }

describe('parseApprovalCheckCase', () => {
  it('is absent for a case that sets no approvalCheck', () => {
    expect(parseApprovalCheckCase(undefined, 'c', 0)).toEqual({})
  })

  it('reads the starting review and the unwanted claims as expected rules findings', () => {
    const parsed = parseApprovalCheckCase(
      {
        ...START,
        unwanted: [{ claim: 'Imports are unsorted.', path: 'a.rs' }, { claim: 'Other.' }],
      },
      'c',
      0,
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

  it('takes a case that lists no unwanted claim when it expects one', () => {
    const parsed = parseApprovalCheckCase(START, 'c', 1)
    expect(parsed.approvalCheck).toMatchObject({
      ...START,
      unwanted: [],
      findings: [],
      skipped: [],
    })
  })

  it.each([
    ['not an object', 'x', 'c.approvalCheck: must be an object'],
    ['no claim at all', { ...START, unwanted: [] }, 'or the case must expect one'],
    ['unwanted that is not a list', { ...START, unwanted: 'x' }, 'or the case must expect one'],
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
    expect(() => parseApprovalCheckCase(raw, 'c', 0)).toThrow(message)
  })
})

describe('the approval-check case in cases.json', () => {
  it('holds the mined positives the approval check once caught, each starting from an Approve', () => {
    const cases = parseEvalCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown, '.')
    const mined = cases.filter((entry) => entry.kind === 'positive' && entry.approvalCheck)
    expect(mined.length).toBeGreaterThanOrEqual(9)
    for (const item of mined) {
      expect(item.expected[0]?.severity, item.id).toBe('high')
      expect(
        item.approvalCheck?.findings.map((finding) => finding.severity),
        item.id,
      ).not.toContain('high')
    }
  })

  it('is the no-mistakes #5011 negative with its unwanted rustfmt claim', () => {
    const cases = parseEvalCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown, '.')
    const item = cases.find((entry) => entry.id === 'no-mistakes-5011-a83ae79')
    expect(item).toMatchObject({ kind: 'negative', expected: [], pr: 5011 })
    expect(item?.approvalCheck?.unwanted[0]?.claim).toContain('rustfmt')
  })
})
