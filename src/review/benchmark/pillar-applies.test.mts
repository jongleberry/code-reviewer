import { describe, expect, it } from 'vitest'

import { COVERAGE_PILLAR } from '../coverage.mts'
import type { EvalCase } from './cases.mts'
import { appliesToPillar, expectedFor } from './pillar-applies.mts'

const finding = (pillar: string) => ({
  pillar,
  severity: 'low',
  path: null,
  lines: null,
  claim: 'c',
})
const item = (fields: Record<string, unknown>) =>
  ({ id: 'c', kind: 'positive', expected: [], ...fields }) as unknown as EvalCase

const planted = item({ coverageFiles: ['a.mts'], expected: [finding('coverage')] })

describe('appliesToPillar for the coverage pass', () => {
  it('runs a case that declares coverageFiles, positive or negative', () => {
    expect(appliesToPillar(planted, COVERAGE_PILLAR)).toBe(true)
    const clean = item({ kind: 'negative', coverageFiles: ['a.mts'] })
    expect(appliesToPillar(clean, COVERAGE_PILLAR)).toBe(true)
  })

  it('skips a case without coverageFiles, even a negative', () => {
    expect(appliesToPillar(item({ kind: 'negative' }), COVERAGE_PILLAR)).toBe(false)
    expect(appliesToPillar(item({ expected: [finding('coverage')] }), COVERAGE_PILLAR)).toBe(false)
  })

  it('never runs a focus-only case', () => {
    expect(
      appliesToPillar(item({ focusOnly: true, coverageFiles: ['a.mts'] }), COVERAGE_PILLAR),
    ).toBe(false)
  })

  it('runs a coverage case on the correctness pillar as the comparison arm, and on no other pillar', () => {
    expect(appliesToPillar(planted, 'correctness')).toBe(true)
    expect(appliesToPillar(planted, 'design')).toBe(false)
    expect(appliesToPillar(planted, 'security')).toBe(false)
  })

  it('keeps the rule for a case with no coverageFiles', () => {
    expect(appliesToPillar(item({ expected: [finding('design')] }), 'design')).toBe(true)
    expect(appliesToPillar(item({ expected: [finding('design')] }), 'correctness')).toBe(false)
  })
})

describe('expectedFor', () => {
  it('lists the findings expected of a pillar', () => {
    const entry = item({ expected: [finding('design'), finding('security')] })
    expect(expectedFor(entry, 'design').map((found) => found.pillar)).toEqual(['design'])
  })

  it('grades the comparison arm against the coverage finding', () => {
    expect(expectedFor(planted, 'correctness')).toHaveLength(1)
    expect(expectedFor(planted, COVERAGE_PILLAR)).toHaveLength(1)
    expect(expectedFor(planted, 'design')).toHaveLength(0)
  })

  it('does not lend a coverage finding to a case that has no coverageFiles', () => {
    expect(expectedFor(item({ expected: [finding('coverage')] }), 'correctness')).toHaveLength(0)
  })
})
