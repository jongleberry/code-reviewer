import { describe, expect, it } from 'vitest'

import { renderCoverage } from './coverage-render.mts'

const ran = {
  ran: true,
  covered: ['src/a.py'],
  leftOut: [],
  failed: [],
  subagents: 1,
  costUsd: 0.25,
}

describe('renderCoverage', () => {
  it('says nothing for a review with no coverage record', () => {
    expect(renderCoverage(undefined)).toEqual([])
  })

  it('says why the pass did not run', () => {
    const [section] = renderCoverage({ ...ran, ran: false, reason: 'light review', covered: [] })
    expect(section).toBe('### Coverage pass\n\nDid not run: light review.')
  })

  it('labels a cost that leaves out an unpriced call', () => {
    const [section] = renderCoverage({ ...ran, partialCost: true })
    expect(section).toContain('cost $0.25 (partial).')
  })

  it('lists what it covered, its cost and its subagent', () => {
    const [section] = renderCoverage(ran)
    expect(section).toContain('Ran 1 subagent, cost $0.25.')
    expect(section).toContain('Covered: `src/a.py`.')
    expect(section).not.toContain('Left out')
    expect(section).not.toContain('failed')
  })

  it('lists failed and left-out files and an unknown cost', () => {
    const [section] = renderCoverage({
      ...ran,
      covered: [],
      failed: ['src/b.py'],
      leftOut: ['src/c.py'],
      subagents: 2,
      costUsd: null,
    })
    expect(section).toContain('Ran 2 subagents, cost unknown.')
    expect(section).toContain('Covered: none.')
    expect(section).toContain('Not read by the coverage pass, its run failed: `src/b.py`.')
    expect(section).toContain('Left out by the cap: `src/c.py`.')
  })
})
