import { fakeExec, request } from '../harness/codex-fake-io.mts'
import { describe, expect, it, vi } from 'vitest'

import { NO_TOOLS } from '../harness/types.mts'
import { DEFAULT_MODEL_PLAN, runModelStep, type StepModels } from './models.mts'
import { RUN_TIMEOUT_MS, SELECT_TIMEOUT_MS } from './run/types.mts'

const answer = JSON.stringify({ type: 'result', total_cost_usd: 0, structured_output: {} })

/** Runs `step` with a request that asks for `asked` and returns the timeout the harness got. */
async function timeoutFor(step: string, asked: number, models: StepModels) {
  const exec = vi.fn(async (..._args: unknown[]) => answer)
  await runModelStep(
    models,
    { keys: [step], fallback: 'small' },
    { prompt: 'p', label: 'Step', maxTurns: 1, schema: {}, can: NO_TOOLS, timeoutMs: asked },
    exec as never,
  )
  const options = exec.mock.calls[0]?.[2] as { timeoutMs?: number } | undefined
  return options?.timeoutMs
}

describe('runModelStep with limits', () => {
  it('keeps the step own timeout when no limit is set', async () => {
    expect(await timeoutFor('verifier', RUN_TIMEOUT_MS, { plan: DEFAULT_MODEL_PLAN })).toBe(
      RUN_TIMEOUT_MS,
    )
    expect(await timeoutFor('select', SELECT_TIMEOUT_MS, { plan: DEFAULT_MODEL_PLAN })).toBe(
      SELECT_TIMEOUT_MS,
    )
  })

  it('gives the select step its own limit and every other step the run limit', async () => {
    const models = {
      plan: DEFAULT_MODEL_PLAN,
      limits: { runTimeoutMs: 600_000, selectTimeoutMs: 30_000 },
    }
    expect(await timeoutFor('select', SELECT_TIMEOUT_MS, models)).toBe(30_000)
    expect(await timeoutFor('verifier', RUN_TIMEOUT_MS, models)).toBe(600_000)
    expect(await timeoutFor('pillar.rules', RUN_TIMEOUT_MS, models)).toBe(600_000)
  })
})

describe('runModelStep with a stall limit', () => {
  const stallFor = async (step: string, models: StepModels) => {
    const exec = vi.fn(async (..._args: unknown[]) => answer)
    await runModelStep(
      models,
      { keys: [step], fallback: 'small' },
      { prompt: 'p', label: 'Step', maxTurns: 1, schema: {}, can: NO_TOOLS, transcript: true },
      exec as never,
    )
    return (exec.mock.calls[0]?.[2] as { stallTimeoutMs?: number } | undefined)?.stallTimeoutMs
  }

  it('gives it to every step but select, and none when the limit is absent', async () => {
    const limits = { runTimeoutMs: 600_000, stallTimeoutMs: 120_000, selectTimeoutMs: 30_000 }
    const models = { plan: DEFAULT_MODEL_PLAN, limits }
    expect(await stallFor('verifier', models)).toBe(120_000)
    expect(await stallFor('pillar.rules', models)).toBe(120_000)
    expect(await stallFor('select', models)).toBeUndefined()
    expect(await stallFor('verifier', { plan: DEFAULT_MODEL_PLAN })).toBeUndefined()
  })
})

it('passes the full Codex limit only outside selection', async () => {
  const models: StepModels = {
    plan: {
      ...DEFAULT_MODEL_PLAN,
      steps: {},
      tiers: {
        ...DEFAULT_MODEL_PLAN.tiers,
        small: [{ harness: 'codex', model: 'm', readsOutsideCheckout: true }],
      },
    },
    limits: { codexFullStallTimeoutMs: 600_000 },
  }
  const exec = fakeExec('{}')
  for (const key of ['pillar.correctness', 'select']) {
    await runModelStep(
      models,
      { keys: [key], fallback: 'small' },
      request({ effort: 'medium' }),
      exec,
    )
  }
  expect(exec.mock.calls.map((call) => call[2]?.stallTimeoutMs)).toEqual([600_000, undefined])
})

it('passes the idle window after a Codex command only outside selection', async () => {
  const models: StepModels = {
    plan: {
      ...DEFAULT_MODEL_PLAN,
      steps: {},
      tiers: {
        ...DEFAULT_MODEL_PLAN.tiers,
        small: [{ harness: 'codex', model: 'm', readsOutsideCheckout: true }],
      },
    },
    limits: { codexCommandIdleMs: 120_000 },
  }
  const exec = fakeExec('{}')
  for (const key of ['pillar.correctness', 'select']) {
    await runModelStep(models, { keys: [key], fallback: 'small' }, request(), exec)
  }
  expect(exec.mock.calls.map((call) => call[2]?.stallAfterCompleted?.ms)).toEqual([
    120_000,
    undefined,
  ])
})
