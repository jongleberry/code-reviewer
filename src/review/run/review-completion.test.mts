import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { DEFAULT_STEP_MODELS } from '../models.mts'
import { addCompletion } from './review-completion.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'
import type { PillarResult } from './types.mts'

const fixture = fileURLToPath(new URL('./fixtures/coverage-pass', import.meta.url))
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const cut: PillarResult = {
  pillar: 'rules',
  model: 'sonnet',
  skills: [],
  reads: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  timedOut: ['claude failed (timeout)'],
  ran: { harness: 'claude', model: 'sonnet', waitedMs: 0 },
}

const exec: Exec = async () =>
  JSON.stringify({ type: 'result', total_cost_usd: 0.1, structured_output: { findings: [] } })

function input() {
  const out = mkdtempSync(join(tmpdir(), 'review-completion-'))
  dirs.push(out)
  cpSync(fixture, out, { recursive: true })
  return {
    pillars: {
      pillars: [{ pillar: 'rules' as const, model: 'sonnet' as const }],
      tree: join(out, 'tree'),
      run: { out, sinceSha: null, hasRules: false },
      mode: 'full' as const,
      jobs: 1,
      contract: 'C',
      runText: SHIPPED_RUN_TEXT,
      readPillar: () => 'PROMPT',
      skills: [],
      models: DEFAULT_STEP_MODELS,
      exec,
    },
    results: [cut],
    judged: [cut],
    coverage: { ran: false, covered: [], leftOut: [], failed: [], subagents: 0, costUsd: null },
  }
}

describe('addCompletion', () => {
  it('finishes a cut-off pillar and returns the judged list with it', async () => {
    const done = await addCompletion(
      { completion: { maxSubagents: 3, generatedPaths: [] } },
      input(),
    )
    expect(done.completion).toMatchObject({ ran: true, recovered: ['rules'] })
    expect(done.judged).toHaveLength(1)
  })

  it('leaves the pillars alone when the review has no completion setting', async () => {
    const done = await addCompletion({}, input())
    expect(done.completion).toMatchObject({ ran: false, reason: 'switched off' })
    expect(done.judged).toEqual([cut])
  })
})
