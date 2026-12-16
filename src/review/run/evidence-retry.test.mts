import { describe, expect, it, vi } from 'vitest'
import { ExecError } from '../benchmark/exec.mts'
import { resolveModelPlan } from '../models.mts'
import { runEvidenceModel, type EvidenceRunInput } from './evidence-run.mts'

const INPUT: EvidenceRunInput = {
  prompt: 'Check logs',
  title: 'Add retries',
  pullRequestSummary: '',
  findings: [],
  sources: [
    {
      source: {
        name: 'aws',
        description: 'Logs',
        commands: ['aws logs'],
        guide: { file: '/guide.md' },
        env: {},
      },
      guide: 'Check retries',
    },
  ],
}
const OPTIONS = { mode: 'full' as const, tree: '/tree' }
const ANSWER = {
  sources: [{ name: 'aws', status: 'checked', queries: [{ command: 'aws logs', result: '0' }] }],
  findings: [],
  claims: [],
}
const result = (structured: unknown) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.4,
    num_turns: 3,
    structured_output: structured,
  })

describe('evidence retry reporting', () => {
  it.each([true, false])(
    'keeps the first crash once after an invalid fallback answer (valid retry: %s)',
    async (valid) => {
      const plan = resolveModelPlan({
        steps: {
          evidence: [
            { harness: 'claude', model: 'sonnet' },
            { harness: 'claude', model: 'opus' },
          ],
        },
      })
      const exec = vi
        .fn()
        .mockRejectedValueOnce(new ExecError('crash', 1, '', null))
        .mockResolvedValueOnce(result({}))
        .mockResolvedValueOnce(result(valid ? ANSWER : {}))

      const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec, models: { plan } })
      expect(exec).toHaveBeenCalledTimes(3)
      expect(run.ran).toMatchObject({
        model: 'sonnet',
        skipped: [{ harness: 'claude', model: 'sonnet', failure: 'crash' }],
      })
      if (valid) expect(run).toMatchObject({ output: ANSWER })
      else expect(run).toMatchObject({ error: expect.any(String) })
    },
  )

  it('still tries Claude after a previously crashed offline model returns blocked evidence', async () => {
    const plan = resolveModelPlan({
      steps: {
        evidence: [
          { harness: 'agy', model: 'm', readsOutsideCheckout: true },
          { harness: 'claude', model: 'sonnet' },
        ],
      },
    })
    const exec = vi
      .fn()
      .mockRejectedValueOnce(new ExecError('crash', 1, '', null))
      .mockResolvedValueOnce(result({}))
      .mockResolvedValueOnce(JSON.stringify({ result: JSON.stringify(ANSWER) }))
      .mockResolvedValueOnce(result(ANSWER))
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec, models: { plan } })
    expect(exec.mock.calls.map(([command]) => command)).toEqual(['agy', 'claude', 'agy', 'claude'])
    expect(run).toMatchObject({
      output: ANSWER,
      ran: {
        harness: 'claude',
        skipped: [{ failure: 'crash' }, { why: 'source blocked in offline sandbox' }],
      },
    })
  })

  it('keeps the first crash when the retry after invalid offline evidence throws', async () => {
    const plan = resolveModelPlan({
      steps: {
        evidence: [
          { harness: 'claude', model: 'sonnet' },
          { harness: 'agy', model: 'm', readsOutsideCheckout: true },
          { harness: 'claude', model: 'opus' },
        ],
      },
    })
    const exec = vi
      .fn()
      .mockRejectedValueOnce(new ExecError('crash', 1, '', null))
      .mockResolvedValueOnce(JSON.stringify({ result: '{}' }))
      .mockRejectedValueOnce(new ExecError('retry crashed', 1, '', null))
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec, models: { plan } })
    expect(run).toMatchObject({
      error: expect.any(String),
      ran: {
        model: 'opus',
        failure: 'crash',
        skipped: [{ model: 'sonnet', failure: 'crash' }],
      },
    })
  })
})
