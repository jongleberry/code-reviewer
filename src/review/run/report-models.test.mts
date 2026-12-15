import { totalLabel, failedReplyCosts } from './report-usage.mts'
import { describe, expect, it } from 'vitest'

import { readAgyResult } from '../../harness/agy-output.mts'
import { renderModelTable, summarizeModels } from '../benchmark/usage-summary.mts'
import { ranRows, renderRan } from './report-models.mts'

const ran = (model: string, waitedMs = 0) => ({ harness: 'claude', model, waitedMs })

describe('ranRows', () => {
  it('lists the steps that recorded a model in review order and skips the rest', () => {
    const rows = ranRows({
      skillSelection: { selected: [], available: 0, usage: null, ran: ran('a') },
      pillars: [
        { pillar: 'rules', model: 'b', ran: ran('b', 1500) },
        { pillar: 'design', model: 'c' },
        { pillar: 'verifier', model: 'd', ran: ran('d') },
      ] as never,
      verifier: { ran: ran('d') },
      evidence: { ran: ran('e') } as never,
    })
    expect(rows.map((row) => [row.step, row.model, row.waitedMs])).toEqual([
      ['selection', 'a', 0],
      ['rules', 'b', 1500],
      ['pillar.verifier', 'd', 0],
      ['verifier', 'd', 0],
      ['evidence', 'e', 0],
    ])
  })

  it('has no row for a run that predates the record', () => {
    const rows = ranRows({
      skillSelection: { selected: [], available: 0, usage: null },
      pillars: [],
      verifier: undefined,
    })
    expect(rows).toEqual([])
  })
})

describe('renderRan', () => {
  it('renders nothing for no rows', () => {
    expect(renderRan([])).toEqual([])
  })

  it('renders a table with the wait in whole seconds', () => {
    const [heading, table] = renderRan([
      { step: 'rules', ...ran('opus', 61_400) },
      { step: 'verifier', harness: 'agy', model: 'gemini-4-neon-medium', waitedMs: 0 },
    ]) as string[]
    expect(heading).toBe('### Models')
    expect(table).toBe(
      [
        '| Step | Harness | Model | Waited on rate limits | Limitations |',
        '| --- | --- | --- | --- | --- |',
        '| rules | claude | opus | 61s | — |',
        '| verifier | agy | gemini-4-neon-medium | 0s | — |',
      ].join('\n'),
    )
  })

  it('shows possible truncation in the affected step’s limitations', () => {
    const [, table] = renderRan([
      { step: 'rules', harness: 'codex', model: 'gpt-x', waitedMs: 0, truncatedReviewInput: true },
    ])
    expect(table).toContain('| rules | codex | gpt-x | 0s | Review input possibly truncated |')
  })

  it('shows a recovered hang in the affected harness cell', () => {
    const [, table] = renderRan([{ step: 'verifier', ...ran('opus'), killedAfterResult: true }])
    expect(table).toContain('| verifier | claude (CLI hung after result) | opus |')
  })

  it('shows omitted references and unenforced prefixes for active and skipped models', () => {
    const [, table, notes] = renderRan([
      { step: 'select', harness: 'codex', model: 'gpt-x', waitedMs: 0, toolsUnenforced: true },
      { step: 'correctness', harness: 'codex', model: 'gpt-x', waitedMs: 0, webOmitted: true },
      {
        step: 'history',
        harness: 'codex',
        model: 'gpt-x',
        waitedMs: 0,
        shellPrefixesUnenforced: true,
      },
      {
        step: 'evidence',
        ...ran('opus'),
        skipped: [
          { harness: 'codex', model: 'gpt-x', why: 'blocked', shellPrefixesUnenforced: true },
        ],
      },
      {
        step: 'verifier',
        ...ran('sonnet'),
        skipped: [{ harness: 'grok', model: 'm', why: 'timeout', webOmitted: true }],
      },
    ])
    expect(table).toContain('| select | codex | gpt-x | 0s | No-tools restriction unenforced |')
    expect(table).toContain('| correctness | codex | gpt-x | 0s | Web references omitted |')
    expect(table).toContain('| history | codex | gpt-x | 0s | Shell prefixes unenforced |')
    expect(notes).toContain('skipped codex gpt-x: blocked (Shell prefixes unenforced)')
    expect(notes).toContain('skipped grok m: timeout (Web references omitted)')
  })

  it('notes each candidate a step moved past and why', () => {
    const skipped = [
      {
        harness: 'agy',
        model: 'gemini-4-neon',
        why: 'refused (agy cannot confine: web hosts (Verifier))',
      },
    ]
    const [, table, notes] = renderRan([
      { step: 'verifier', ...ran('sonnet'), skipped },
    ]) as string[]
    expect(table).toContain('| verifier | claude | sonnet | 0s |')
    expect(notes).toBe(
      '- verifier: skipped agy gemini-4-neon: refused (agy cannot confine: web hosts (Verifier))',
    )
  })
})

it('lists agy tokens even when the CLI omits cost', () => {
  const stdout = JSON.stringify({
    usage: { input_tokens: 10, cache_read_tokens: 30, output_tokens: 2 },
  })
  const { usage } = readAgyResult(stdout, 'verifier', 'gemini-4-neon-medium')
  const table = renderModelTable([{ name: 'verifier', models: summarizeModels([usage]) }])
  expect(table).toContain('| verifier | gemini-4-neon-medium | 1 | 40 | 2 | unknown |')
})

it('labels estimated totals and an unknown reply cost', () => {
  const row = {
    model: 'test',
    runs: 1,
    inputTokens: 1,
    outputTokens: 1,
    costUsd: 1,
    estimated: true as const,
  }
  const estimated = { usageByModel: [{ name: 'pillars', models: [row] }] }
  expect(totalLabel(estimated, '$1')).toContain('includes API-equivalent estimates')
  const unknown = {
    usageByModel: [{ name: 'replies', costUsd: null, models: [{ ...row, costUsd: null }] }],
  }
  expect(failedReplyCosts(unknown.usageByModel).failedReplies).toBe(0)
  expect(totalLabel(unknown, '$0')).toContain('unknown')
})
