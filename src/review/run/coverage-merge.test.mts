import { describe, expect, it } from 'vitest'

import { COVERAGE_PILLAR } from '../coverage.mts'
import { mergeCoverageRuns } from './coverage-merge.mts'
import { reportIncomplete } from './incomplete.mts'
import type { PillarResult } from './types.mts'

const run = (over: Partial<PillarResult> = {}): PillarResult => ({
  pillar: COVERAGE_PILLAR,
  model: 'sonnet',
  skills: [],
  reads: [],
  searches: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ...over,
})
const timedOut = (): PillarResult =>
  run({ error: 'claude failed (timeout)', timedOut: ['claude failed (timeout)'] })

describe('mergeCoverageRuns and unfinished', () => {
  it('keeps one subagent giving up behind a complete one', () => {
    const merged = mergeCoverageRuns([run(), run({ unfinished: ['reads failed'] })])
    expect(merged.unfinished).toEqual(['reads failed'])
    expect(reportIncomplete([merged]).incomplete?.reasons).toMatchObject([{ kind: 'unfinished' }])
  })

  it('records none when every subagent finished', () => {
    expect(mergeCoverageRuns([run(), run()])).not.toHaveProperty('unfinished')
  })
})

describe('mergeCoverageRuns and timeouts', () => {
  it('keeps a timeout behind a subagent that answered', () => {
    const merged = mergeCoverageRuns([run(), timedOut()])
    expect(merged.error).toBeUndefined()
    expect(merged.timedOut).toEqual(['claude failed (timeout)'])
    expect(reportIncomplete([merged]).incomplete?.reasons).toHaveLength(1)
  })

  it('keeps every timeout when all the subagents timed out', () => {
    const merged = mergeCoverageRuns([timedOut(), timedOut()])
    expect(merged.error).toBeDefined()
    expect(merged.timedOut).toHaveLength(2)
  })

  it('records no timeout when every subagent answered', () => {
    expect(mergeCoverageRuns([run(), run()])).not.toHaveProperty('timedOut')
  })
})
