import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { parseUsage } from '../../harness/claude-usage.mts'
import { resolveModelPlan } from '../models.mts'
import { markDropped } from './report-pillars.mts'
import { failedSkips } from './failed-skips.mts'
import { flattenFindings } from './report.mts'
import { ranRows } from './report-models.mts'
import { runPillars, type PillarsInput } from './pillars.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const finding = (title: string) => ({ severity: 'high', title, body: 'B', path: 'a.ts', line: 3 })
const answer = (findings: unknown[], cost = 0.5) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: cost,
    num_turns: 4,
    structured_output: { findings },
  })

describe('correctness samples', () => {
  function sample(exec: Exec, correctness = 2) {
    const out = mkdtempSync(join(tmpdir(), 'samples-'))
    dirs.push(out)
    const input: PillarsInput = {
      exec,
      tree: '/tree',
      run: { out, sinceSha: null, hasRules: false },
      jobs: 2,
      mode: 'full',
      contract: 'contract',
      runText: SHIPPED_RUN_TEXT,
      readPillar: () => 'correctness',
      skills: [],
      pillars: [{ pillar: 'correctness', model: 'sonnet' }],
      effort: 'high',
      models: { plan: resolveModelPlan({ samples: { correctness } }) },
    }
    return { input, out }
  }

  it.each([
    [1, 'high'],
    [2, 'medium'],
    [2, 'low'],
  ] as const)('runs once with %i at %s effort', async (count, effort) => {
    const { input } = sample(async () => answer([finding('one')]), count)
    const results = await runPillars({ ...input, effort })
    expect(results.map((r) => r.findings.length)).toEqual([1])
    expect(results[0]).not.toHaveProperty('sample')
  })

  it('saves both answers and combines only identical claims on overlapping lines', async () => {
    const exec = vi
      .fn<Exec>()
      .mockResolvedValueOnce(answer([finding('same')]))
      .mockResolvedValueOnce(
        answer([
          { ...finding('same'), startLine: 3, line: 5, severity: 'blocking' },
          finding('other'),
          { ...finding('same'), line: 7 },
        ]),
      )
    const { input, out } = sample(exec)
    const pillars = await runPillars(input)
    for (const [name, count] of [
      ['correctness', 1],
      ['correctness.2', 3],
    ] as const) {
      expect(
        JSON.parse(readFileSync(join(out, 'pillars', name + '.json'), 'utf8')).findings,
      ).toHaveLength(count)
    }
    expect(flattenFindings(pillars)).toMatchObject([
      { title: 'same', severity: 'blocking', sampleSources: [1, 2] },
      { title: 'other' },
      { title: 'same', line: 7 },
    ])
    const rows = markDropped(pillars, {
      summary: 'summary',
      pullRequestSummary: 'change',
      findings: [],
      sources: [[0, 2]],
      dropped: new Map([[1, 'Different claim']]),
      questions: [],
      fixedThreadIds: [],
      dependencies: [],
      skills: [],
      usage: parseUsage({ total_cost_usd: 0.5, num_turns: 1 }),
    })
    expect(rows.map((row) => row.findings.map((f) => f.dropped))).toEqual([
      [false],
      [false, true, false],
    ])
    expect(
      ranRows({
        pillars,
        skillSelection: { available: 0, selected: [], usage: null },
        verifier: undefined,
      }).map((row) => row.step),
    ).toEqual(['correctness', 'correctness.2'])
  })

  it('retains the stronger first finding and separates earlier lines on later passes', async () => {
    const exec = vi
      .fn<Exec>()
      .mockResolvedValueOnce(answer([finding('same')]))
      .mockResolvedValueOnce(answer([{ ...finding('same'), severity: 'low' }]))
      .mockResolvedValueOnce(answer([{ ...finding('same'), line: 1 }]))
    const { input } = sample(exec, 3)
    expect(flattenFindings(await runPillars(input))).toMatchObject([
      { line: 3, severity: 'high', sampleSources: [1, 2] },
      { line: 1, sampleSources: [3] },
    ])
  })

  it('reports one skipped pillar if all samples fail', async () => {
    const { input } = sample(async () => 'invalid')
    expect(failedSkips(await runPillars(input))).toMatchObject([{ pillar: 'correctness' }])
  })

  it('keeps the successful pass without reporting correctness as skipped', async () => {
    const exec = vi
      .fn<Exec>()
      .mockResolvedValueOnce(answer([finding('kept')]))
      .mockResolvedValue('invalid')
    const { input } = sample(exec)
    const results = await runPillars({ ...input, jobs: 1 })
    expect(results[1]?.failedAttempts).toHaveLength(2)
    expect(failedSkips(results)).toEqual([])
    expect(flattenFindings(results)).toMatchObject([{ title: 'kept' }])
  })

  it('removes obsolete pass files when the same directory is reused for a light review', async () => {
    const { input, out } = sample(async () => answer([]), 3)
    expect(await runPillars(input)).toHaveLength(3)
    expect(await runPillars({ ...input, effort: 'low' })).toHaveLength(1)
    expect(readdirSync(join(out, 'pillars'))).toEqual(['correctness.json'])
  })

  it('keeps disjoint locations separate across a higher-severity overlapping range', async () => {
    const exec = vi
      .fn<Exec>()
      .mockResolvedValueOnce(answer([finding('same')]))
      .mockResolvedValueOnce(
        answer([{ ...finding('same'), startLine: 3, line: 5, severity: 'blocking' }]),
      )
      .mockResolvedValueOnce(answer([{ ...finding('same'), line: 5 }]))
    const { input } = sample(exec, 3)
    expect(flattenFindings(await runPillars(input))).toMatchObject([
      { severity: 'blocking', sampleSources: [1, 2] },
      { severity: 'high', sampleSources: [3] },
    ])
  })
})
