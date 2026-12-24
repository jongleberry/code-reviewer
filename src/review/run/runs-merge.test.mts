import { describe, expect, it } from 'vitest'

import { COVERAGE_PILLAR } from '../coverage.mts'
import { mergeRuns } from './runs-merge.mts'
import { reportIncomplete } from './incomplete.mts'
import type { PillarResult } from './types.mts'

const run = (over: Partial<PillarResult> = {}): PillarResult => ({
  pillar: COVERAGE_PILLAR,
  model: 'sonnet',
  skills: [],
  searches: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ...over,
})
const timedOut = (): PillarResult =>
  run({ error: 'claude failed (timeout)', timedOut: ['claude failed (timeout)'] })

describe('mergeRuns and timeouts', () => {
  it('keeps a timeout behind a subagent that answered', () => {
    const merged = mergeRuns([run(), timedOut()])
    expect(merged.error).toBeUndefined()
    expect(merged.timedOut).toEqual(['claude failed (timeout)'])
    expect(reportIncomplete([merged]).incomplete?.reasons).toHaveLength(1)
  })

  it('keeps every timeout when all the subagents timed out', () => {
    const merged = mergeRuns([timedOut(), timedOut()])
    expect(merged.error).toBeDefined()
    expect(merged.timedOut).toHaveLength(2)
  })

  it('keeps a missing answer behind a subagent that answered', () => {
    const merged = mergeRuns([run(), run({ error: 'boom', noAnswer: ['boom'] })])
    expect(reportIncomplete([merged]).incomplete?.reasons).toMatchObject([{ kind: 'no-answer' }])
  })

  it('keeps the cut input of every subagent', () => {
    const merged = mergeRuns([run({ cutInput: ['a'] }), run({ cutInput: ['b'] })])
    expect(merged.cutInput).toEqual(['a', 'b'])
  })

  it('records no timeout when every subagent answered', () => {
    expect(mergeRuns([run(), run()])).not.toHaveProperty('timedOut')
  })
})
