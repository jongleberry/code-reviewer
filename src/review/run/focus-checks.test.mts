import { describe, expect, it } from 'vitest'

import type { Finding } from '../finding.mts'
import { FOCUS_PILLAR, type FocusAnswer, type FocusOrigin } from '../focus.mts'
import { findingChecks } from './focus-checks.mts'

const finding = (title: string, pillar: Finding['pillar'] = FOCUS_PILLAR): Finding => ({
  pillar,
  severity: 'medium',
  title,
  body: 'Body.',
})

const answer = (origin: FocusOrigin): FocusAnswer => ({
  point: 'p',
  origin,
  status: 'does_not_hold',
  basis: 'b',
})

describe('findingChecks', () => {
  const pillarFinding = finding('From a pillar', 'correctness')
  const gate = finding('From the gate check')
  const requested = finding('From a requester point')
  const focus = {
    answers: [answer('target:fixture-check'), answer('requester')],
    calls: [
      { answers: [0], findings: [gate] },
      { answers: [1], findings: [requested] },
    ],
  }
  const findings = [pillarFinding, gate, requested]

  it('names the targeted check whose call raised the finding a verified one confirms', () => {
    expect(findingChecks([[1], [0, 1]], findings, focus)).toEqual([
      'target:fixture-check',
      'target:fixture-check',
    ])
  })

  it('has none for a pillar finding, a requester point, or a finding the verifier added', () => {
    expect(findingChecks([[0], [2], []], findings, focus)).toEqual([null, null, null])
  })

  it('has none when two checks raised the findings it confirms, or without a focus step', () => {
    const other = finding('From another check')
    const two = {
      answers: [answer('target:a'), answer('target:b')],
      calls: [
        { answers: [0], findings: [gate] },
        { answers: [1], findings: [other] },
      ],
    }
    expect(findingChecks([[0, 1]], [gate, other], two)).toEqual([null])
    expect(findingChecks([[1]], findings, undefined)).toEqual([null])
  })

  it('has none for a source index that names no input finding', () => {
    expect(findingChecks([[9]], findings, focus)).toEqual([null])
  })
})
