import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { DEFAULT_STEP_MODELS } from '../models.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import type { Finding } from '../finding.mts'
import { withExtraPillars } from './extra-pillar-schema.mts'
import { addCoverage, withCarriedCoverage } from './review-coverage.mts'
import type { PillarResult } from './types.mts'
import { REVIEW_VERIFIER_SCHEMA } from './verify.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'

const fixture = fileURLToPath(new URL('./fixtures/coverage-pass', import.meta.url))
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const rules: PillarResult = {
  pillar: 'rules',
  model: 'sonnet',
  skills: [],
  reads: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ran: { harness: 'claude', model: 'sonnet', waitedMs: 0 },
}

const exec: Exec = async () =>
  JSON.stringify({ type: 'result', total_cost_usd: 0.1, structured_output: { findings: [] } })

function input() {
  const out = mkdtempSync(join(tmpdir(), 'review-coverage-'))
  dirs.push(out)
  cpSync(fixture, out, { recursive: true })
  return {
    mode: 'full' as const,
    run: { out, sinceSha: null, hasRules: false },
    tree: join(out, 'tree'),
    results: [rules],
    judged: [rules],
    extraPillars: ['guard'],
    contract: 'C',
    runText: SHIPPED_RUN_TEXT,
    readPillar: () => 'COVERAGE',
    contextFile: undefined,
    settings: {},
    models: DEFAULT_STEP_MODELS,
    exec,
  }
}

describe('addCoverage', () => {
  it('adds the pass after the pillars judged and names it among the pillars a finding may come from', async () => {
    const covered = await addCoverage(
      { coverage: { enabled: true, maxSubagents: 3, generatedPaths: [] } },
      input(),
    )
    expect(covered.judged.map((result) => result.pillar)).toEqual(['rules', COVERAGE_PILLAR])
    expect(covered.extraPillars).toEqual(['guard', COVERAGE_PILLAR])
    expect(covered.coverage.ran).toBe(true)
    expect(covered.unreviewed).toBeUndefined()
  })

  it('reports how many changed files nobody reviewed', async () => {
    const covered = await addCoverage(
      { coverage: { enabled: true, maxSubagents: 1, generatedPaths: [] } },
      input(),
    )
    expect(covered.unreviewed).toEqual({ count: 2, total: 10 })
  })

  it('leaves the pillars alone when the review has no coverage setting', async () => {
    const covered = await addCoverage({}, input())
    expect(covered.judged.map((result) => result.pillar)).toEqual(['rules'])
    expect(covered.extraPillars).toEqual(['guard'])
    expect(covered.coverage).toMatchObject({ ran: false, reason: 'switched off' })
    expect(covered.unreviewed).toEqual({ count: 8, total: 10 })
  })
})

describe('withCarriedCoverage', () => {
  const finding = (pillar: string) => ({ pillar }) as Finding

  it('adds coverage when a carried finding has it and the pass did not run', () => {
    const names = withCarriedCoverage(['guard'], [finding('rules'), finding(COVERAGE_PILLAR)])
    expect(names).toEqual(['guard', COVERAGE_PILLAR])
    const schema = JSON.stringify(withExtraPillars(REVIEW_VERIFIER_SCHEMA, names))
    expect(schema).toContain(`"${COVERAGE_PILLAR}"`)
  })

  it('leaves the names alone when no finding has it, or the name is already there', () => {
    expect(withCarriedCoverage(['guard'], [finding('rules')])).toEqual(['guard'])
    expect(withCarriedCoverage([COVERAGE_PILLAR], [finding(COVERAGE_PILLAR)])).toEqual([
      COVERAGE_PILLAR,
    ])
  })
})
