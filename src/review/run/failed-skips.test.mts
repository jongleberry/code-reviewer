import { describe, expect, it } from 'vitest'

import { failedSkips } from './failed-skips.mts'
import type { PillarResult } from './types.mts'

const result = (pillar: PillarResult['pillar'], error?: string): PillarResult => ({
  pillar,
  model: 'sonnet',
  skills: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ...(error === undefined ? {} : { error }),
})

describe('failedSkips', () => {
  it('lists each pillar that never answered, with the first line of its error', () => {
    expect(failedSkips([result('rules', 'boom\nstack'), result('design')])).toEqual([
      { pillar: 'rules', reason: 'The run failed twice: boom' },
    ])
  })

  it('never lists the guard step, so its failure cannot turn an approval into a comment', () => {
    const guard = result('guard' as PillarResult['pillar'], 'boom')
    expect(failedSkips([guard, result('rules', 'x')]).map((entry) => entry.pillar)).toEqual([
      'rules',
    ])
  })
})
