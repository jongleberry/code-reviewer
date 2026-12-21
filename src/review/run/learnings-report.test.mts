import { describe, expect, it } from 'vitest'

import type { Usage } from '../benchmark/usage.mts'
import { costBreakdown } from './report-cost.mts'
import { buildReport, type ReportInput } from './report.mts'
import { renderReport } from './report-render.mts'

const INPUT: ReportInput = {
  repo: 'acme/widgets',
  pr: 2,
  title: 'Mine',
  headSha: 'a'.repeat(40),
  mode: 'light',
  effort: 'low',
  reasons: [],
  verdict: 'Approve',
  skipped: [],
  skillSelection: { selected: [], available: 0, usage: null },
  pillars: [],
}

const usage: Usage = {
  costUsd: 0.25,
  turns: 1,
  durationMs: 1,
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  byModel: {},
}

describe('a report with a learnings read', () => {
  it('lists what was kept and why, and counts its cost', () => {
    const data = buildReport({
      ...INPUT,
      learnings: {
        offered: 3,
        kept: [
          { id: 'L1', title: 'Cache', why: 'edits the cache' },
          { id: 'L2', title: 'Retry', why: '' },
        ],
        usage,
      },
    })
    expect(costBreakdown(data)).toMatchObject({ learnings: 0.25, total: 0.25 })
    const text = renderReport(data)
    expect(text).toContain(
      'Learnings: 2 of 3 kept: Cache (edits the cache); Retry (no reason given).',
    )
    expect(text).toContain(', learnings $0.25')
  })

  it('says why a read failed and that none was kept', () => {
    const data = buildReport({
      ...INPUT,
      learnings: { offered: 0, kept: [], error: 'HTTP 503', usage: null },
    })
    expect(renderReport(data)).toContain('Learnings: 0 of 0 kept. Read error: HTTP 503.')
    expect(data.usageByModel.map((step) => step.name)).not.toContain('learnings')
  })

  it('shows nothing about learnings without a service', () => {
    const data = buildReport(INPUT)
    expect(data).not.toHaveProperty('learnings')
    expect(renderReport(data)).not.toContain('earnings')
  })
})
