import { writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { StallError, ExecError } from '../benchmark/exec.mts'
import { resolveModelPlan } from '../models.mts'
import type { Finding } from '../finding.mts'
import type { EvidenceSource } from '../rules/evidence-parse.mts'
import { claudeTools } from '../../harness/claude-args.mts'
import { evidenceCapabilities } from './pillar-capabilities.mts'
import {
  EVIDENCE_MODEL,
  buildEvidenceRunPrompt,
  evidenceEnv,
  runEvidenceModel,
  type UsableSource,
} from './evidence-run.mts'

const source = (name: string, commands: string[], env: Record<string, string>): EvidenceSource => ({
  name,
  description: `${name} data.`,
  guide: { file: '/g.md' },
  commands,
  env,
})

const AWS: UsableSource = {
  source: source('aws', ['aws logs filter-log-events', 'aws cloudwatch get-metric-data'], {
    AWS_PROFILE: 'secret-profile',
  }),
  guide: 'Use the /app log group.',
}
const DD: UsableSource = {
  source: source('dd', ['dogctl metrics query', 'aws logs filter-log-events'], { DD_SITE: 'eu' }),
  guide: 'Scope by service.',
}

const FINDINGS: Finding[] = [
  {
    pillar: 'correctness',
    severity: 'high',
    title: 'Retries loop',
    body: 'Retries forever.',
    path: 'a.ts',
  },
  { pillar: 'design', severity: 'low', title: 'Nit', body: 'Rename it.' },
]

const INPUT = {
  prompt: 'EVIDENCE prompt text',
  title: 'Add retries',
  pullRequestSummary: 'It adds retries.',
  findings: FINDINGS,
  sources: [AWS, DD],
}

const OPTIONS = { mode: 'full' as const, tree: '/tree' }

const ANSWER = {
  sources: [
    {
      name: 'aws',
      status: 'checked',
      queries: [{ command: 'aws logs filter-log-events', result: '0' }],
    },
    { name: 'dd', status: 'not-applicable', reason: 'No metrics.', queries: [] },
  ],
  findings: [{ id: 'F1', effect: 'contradicts', note: 'Never retried.' }],
  claims: [],
}

const result = (structured: unknown, cost = 0.4) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: cost,
    num_turns: 3,
    structured_output: structured,
  })

describe('evidence tool grants', () => {
  it('offers Bash and allows only the given prefixes, once each, beside the read tools', () => {
    expect(
      claudeTools(
        evidenceCapabilities(['aws logs get-query-results', 'aws logs get-query-results'], {}),
      ),
    ).toEqual({
      tools: 'Read,Grep,Glob,Bash',
      allowedTools: 'Read,Grep,Glob,Bash(aws logs get-query-results:*)',
    })
  })
})

describe('evidenceEnv', () => {
  it('merges every source env', () => {
    expect(evidenceEnv([AWS.source, DD.source])).toEqual({
      AWS_PROFILE: 'secret-profile',
      DD_SITE: 'eu',
    })
  })
})

describe('buildEvidenceRunPrompt', () => {
  const prompt = buildEvidenceRunPrompt(INPUT)

  it('gives the run the prompt, the findings by id, and each source with its guide and commands', () => {
    expect(prompt.startsWith('EVIDENCE prompt text')).toBe(true)
    expect(prompt).toContain('"id": "F1"')
    expect(prompt).toContain('"id": "F2"')
    expect(prompt).toContain('Retries forever.')
    expect(prompt).toContain('Pull request: Add retries')
    expect(prompt).toContain('### aws')
    expect(prompt).toContain('Applies to: aws data.')
    expect(prompt).toContain('`aws logs filter-log-events`, `aws cloudwatch get-metric-data`')
    expect(prompt).toContain('Use the /app log group.')
    expect(prompt).toContain('Scope by service.')
  })

  it('never includes an env value', () => {
    expect(prompt).not.toContain('secret-profile')
  })

  it('gives the current time from the injected clock as ISO UTC, seconds, and milliseconds', () => {
    const at = new Date('2026-03-04T05:06:07.089Z')
    expect(buildEvidenceRunPrompt(INPUT, at)).toContain(
      'Current time: 2026-03-04T05:06:07.089Z (UTC), 1772600767 epoch seconds, 1772600767089 epoch milliseconds.',
    )
    expect(prompt).toMatch(/Current time: \d{4}-\d\d-\d\dT/u)
  })

  it('says so when there is no summary', () => {
    expect(buildEvidenceRunPrompt({ ...INPUT, pullRequestSummary: '' })).toContain('(no summary)')
  })
})

describe('runEvidenceModel', () => {
  const offlineAws = { ...AWS, source: { ...AWS.source, env: {} } }

  it.each(['agy', 'grok'])(
    'discards command results from %s and retries on Claude when available',
    async (harness) => {
      const candidate = { harness, model: 'm', readsOutsideCheckout: true as const }
      const answer = {
        ...ANSWER,
        claims: [{ claim: 'Retries', effect: 'supports', note: 'Recorded' }],
      }
      const exec = vi.fn(async (command: string) => {
        if (command === 'claude') return result(ANSWER)
        return JSON.stringify(
          command === 'agy' ? { result: JSON.stringify(answer) } : { structuredOutput: answer },
        )
      })
      const offlineDD = { ...DD, source: { ...DD.source, env: {} } }
      const input = { ...INPUT, sources: [offlineAws, offlineDD] }
      const run = (evidence: { harness: string; model: string }[]) =>
        runEvidenceModel(input, {
          ...OPTIONS,
          exec,
          models: { plan: resolveModelPlan({ steps: { evidence } }) },
        })
      expect(await run([candidate])).toMatchObject({
        output: {
          sources: [
            { name: 'aws', status: 'blocked', queries: [] },
            { name: 'dd', status: 'not-applicable', reason: 'No metrics.' },
          ],
          findings: [],
          claims: [],
        },
      })
      expect(await run([candidate, { harness: 'claude', model: 'sonnet' }])).toMatchObject({
        ran: { harness: 'claude', skipped: [{ harness, shellPrefixesUnenforced: true }] },
        output: ANSWER,
      })
    },
  )

  it.each([true, false])(
    'requires prefix enforcement when any source sets env (fallback: %s)',
    async (fallback) => {
      const codex = { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true as const }
      const plan = resolveModelPlan({
        steps: { evidence: fallback ? [codex, { harness: 'claude', model: 'sonnet' }] : [codex] },
      })
      const exec = vi.fn(
        async (_command: string, _args: string[], _options?: { env?: Record<string, string> }) =>
          result(ANSWER),
      )
      const credentialed = {
        ...DD,
        source: { ...DD.source, env: { DD_TOKEN: 'fixture-only-value' } },
      }
      const run = await runEvidenceModel(
        { ...INPUT, sources: [offlineAws, credentialed] },
        { ...OPTIONS, models: { plan }, exec },
      )
      expect(exec.mock.calls.map(([command]) => command)).toEqual(fallback ? ['claude'] : [])
      if (fallback) {
        expect(exec.mock.calls[0]?.[2]?.env).toEqual(credentialed.source.env)
        expect(run).toMatchObject({
          ran: { harness: 'claude', skipped: [{ harness: 'codex' }] },
          output: ANSWER,
        })
      } else expect(run).toHaveProperty('error')
      expect(JSON.stringify(run)).not.toContain('fixture-only-value')
    },
  )

  it.each([
    { blocked: true, fallback: true, expected: 'claude' },
    { blocked: false, fallback: true, expected: 'codex' },
    { blocked: true, fallback: false, expected: 'codex' },
  ])(
    'keeps offline evidence unless blocked with a fallback ($blocked, $fallback)',
    async ({ blocked, fallback, expected }) => {
      const codex = { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true as const }
      const plan = resolveModelPlan({
        steps: { evidence: fallback ? [codex, { harness: 'claude', model: 'sonnet' }] : [codex] },
      })
      const exec = vi.fn(async (command: string, args: string[]) => {
        if (command === 'claude') return result(ANSWER)
        const sources = blocked
          ? [{ name: 'aws', status: 'blocked', reason: 'Network disabled', queries: [] }]
          : [{ name: 'aws', status: 'not-applicable', reason: 'No matching service', queries: [] }]
        writeFileSync(
          args[args.indexOf('-o') + 1] ?? '',
          JSON.stringify({ sources, claims: [], findings: [] }),
        )
        return '{"type":"turn.completed","usage":{"input_tokens":42}}'
      })
      const run = await runEvidenceModel(
        { ...INPUT, sources: [offlineAws] },
        { ...OPTIONS, models: { plan }, exec },
      )
      expect(exec.mock.calls.map(([command]) => command)).toEqual(
        expected === 'claude' ? ['codex', 'claude'] : ['codex'],
      )
      expect(run).toMatchObject({
        ran: { harness: expected },
        usage: { byModel: { 'gpt-x': { inputTokens: 42 } } },
      })
      if (expected === 'claude') {
        expect(run).toMatchObject({
          output: { sources: [{ name: 'aws', status: 'checked' }] },
          ran: { skipped: [{ harness: 'codex', shellPrefixesUnenforced: true }] },
        })
      } else
        expect(run).toMatchObject({
          output: { sources: [{ status: blocked ? 'blocked' : 'not-applicable' }] },
        })
    },
  )

  it.each(['quota', 'malformed', 'no checks', 'lost local query'])(
    'keeps the checked offline source when Claude returns %s',
    async (failure) => {
      const plan = resolveModelPlan({
        steps: {
          evidence: [
            { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true },
            { harness: 'claude', model: 'sonnet' },
          ],
        },
      })
      const local = { source: source('local', ['git diff'], {}), guide: 'Read local changes.' }
      const answer = {
        ...ANSWER,
        sources: [
          {
            name: 'local',
            status: 'checked',
            queries: [{ command: 'git diff HEAD', result: 'No changes' }],
          },
          { name: 'aws', status: 'blocked', reason: 'Offline', queries: [] },
        ],
      }
      const exec = vi.fn(async (command: string, args: string[]) => {
        if (command === 'codex') {
          writeFileSync(args[args.indexOf('-o') + 1] ?? '', JSON.stringify(answer))
          return '{"type":"turn.completed","usage":{"input_tokens":42}}'
        }
        if (failure === 'quota')
          throw new ExecError(
            'limited',
            1,
            JSON.stringify({
              type: 'result',
              is_error: true,
              api_error: 'usage_limit_reached',
              total_cost_usd: 0.2,
            }),
            null,
          )
        if (failure === 'lost local query') return result(ANSWER, 0.2)
        return result(failure === 'malformed' ? {} : { sources: [], findings: [], claims: [] }, 0.2)
      })
      const run = await runEvidenceModel(
        { ...INPUT, sources: [local, offlineAws] },
        { ...OPTIONS, models: { plan }, exec },
      )
      expect(exec.mock.calls.map(([command]) => command)).toEqual(['codex', 'claude'])
      expect(run).toMatchObject({
        output: answer,
        ran: { harness: 'codex', model: 'gpt-x', shellPrefixesUnenforced: true },
        usage: { inputTokens: 42 },
      })
      if ('output' in run)
        expect(
          (run.usage.costUsd ?? 0) +
            run.failedAttempts.reduce((sum, item) => sum + (item.usage?.costUsd ?? 0), 0),
        ).toBe(0.2)
    },
  )

  it('retries a blocked source on Claude when another offline check has no query', async () => {
    const plan = resolveModelPlan({
      steps: {
        evidence: [
          { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true },
          { harness: 'claude', model: 'sonnet' },
        ],
      },
    })
    const exec = vi.fn(async (command: string, args: string[]) => {
      if (command === 'claude') return result(ANSWER)
      const sources = [
        { name: 'aws', status: 'blocked', reason: 'Offline', queries: [] },
        { name: 'dd', status: 'checked', queries: [] },
      ]
      writeFileSync(
        args[args.indexOf('-o') + 1] ?? '',
        JSON.stringify({ sources, claims: [], findings: [] }),
      )
      return '{"type":"turn.completed","usage":{"input_tokens":42}}'
    })
    const run = await runEvidenceModel(
      { ...INPUT, sources: [offlineAws, { ...DD, source: { ...DD.source, env: {} } }] },
      { ...OPTIONS, models: { plan }, exec },
    )
    expect(exec.mock.calls.map(([command]) => command)).toEqual(['codex', 'claude'])
    expect(run).toMatchObject({
      output: ANSWER,
      ran: { harness: 'claude' },
      failedAttempts: [{ usage: { inputTokens: 42 } }],
    })
  })

  it('runs sonnet in the tree with only the configured commands and the sources env', async () => {
    const exec = vi.fn(async () => result(ANSWER))
    const run = await runEvidenceModel(INPUT, {
      ...OPTIONS,
      exec,
      settings: { enabledPlugins: {} },
      now: () => new Date('2026-03-04T05:06:07.089Z'),
    })
    expect(exec).toHaveBeenCalledOnce()
    const [command, args, options] = exec.mock.calls[0] as unknown as [
      string,
      string[],
      { cwd: string; env: Record<string, string> },
    ]
    const flag = (name: string) => args[args.indexOf(name) + 1]
    expect(command).toBe('claude')
    expect(args.join('\n')).toContain('1772600767089 epoch milliseconds')
    expect(flag('--model')).toBe(EVIDENCE_MODEL)
    expect(flag('--tools')).toBe('Read,Grep,Glob,Bash')
    expect(flag('--allowedTools')).toBe(
      'Read,Grep,Glob,Bash(aws logs filter-log-events:*),Bash(aws cloudwatch get-metric-data:*),Bash(dogctl metrics query:*)',
    )
    expect(flag('--permission-mode')).toBe('dontAsk')
    expect(args).toContain('--strict-mcp-config')
    expect(flag('--settings')).toBe('{"enabledPlugins":{},"advisorModel":""}')
    expect(args).not.toContain('--agents')
    expect(options.cwd).toBe('/tree')
    expect(options.env).toEqual({ AWS_PROFILE: 'secret-profile', DD_SITE: 'eu' })
    expect(args.join(' ')).not.toContain('secret-profile')
    expect('output' in run && run.output.findings).toEqual([
      { id: 'F1', effect: 'contradicts', note: 'Never retried.' },
    ])
    expect('usage' in run && run.usage.costUsd).toBe(0.4)
  })

  it('retries once after an invalid answer and keeps the failed attempt cost', async () => {
    const exec = vi
      .fn()
      .mockResolvedValueOnce(
        result(
          { sources: [{ name: 'aws', status: 'checked', queries: [] }], findings: [], claims: [] },
          0.3,
        ),
      )
      .mockResolvedValueOnce(result(ANSWER))
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec })
    expect(exec).toHaveBeenCalledTimes(2)
    expect('output' in run).toBe(true)
    expect(run.failedAttempts).toHaveLength(1)
    expect(run.failedAttempts[0]?.error).toContain('checked without a recorded query')
    expect(run.failedAttempts[0]?.usage?.costUsd).toBe(0.3)
  })

  it('reports the error after two failures and never throws', async () => {
    const exec = vi.fn(async () => 'not json')
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec })
    expect(exec).toHaveBeenCalledTimes(2)
    expect(run).toMatchObject({ error: 'Evidence run did not print JSON.' })
    expect(run.failedAttempts).toHaveLength(2)
  })

  it('retries a crashed fallback without restarting the stalled candidate', async () => {
    const plan = resolveModelPlan({
      steps: {
        evidence: [
          { harness: 'claude', model: 'sonnet' },
          { harness: 'claude', model: 'opus' },
        ],
      },
    })
    const seen: string[] = []
    const exec = async (_command: string, args: string[]) => {
      const model = args[args.indexOf('--model') + 1] as string
      seen.push(model)
      if (model === 'sonnet') throw new StallError('stalled', null, '', { killed: true })
      if (seen.length === 3) throw new ExecError('crash', 1, '', null)
      return result(ANSWER)
    }
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec, models: { plan } })
    expect(seen).toEqual(['sonnet', 'sonnet', 'opus', 'opus'])
    expect(run).toMatchObject({ output: ANSWER })
  })

  it('keeps a stalled fallback from turning into a quota-only retry', async () => {
    const plan = resolveModelPlan({
      steps: {
        evidence: [
          { harness: 'claude', model: 'sonnet' },
          { harness: 'claude', model: 'opus' },
        ],
      },
    })
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if (args[args.indexOf('--model') + 1] === 'sonnet') {
        throw new ExecError(
          'limited',
          1,
          JSON.stringify({
            type: 'result',
            is_error: true,
            api_error: 'usage_limit_reached',
          }),
          null,
        )
      }
      throw new StallError('stalled', null, '', { killed: true })
    })
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec, models: { plan } })
    expect(exec).toHaveBeenCalledTimes(3)
    expect(run.ran).toMatchObject({ model: 'opus', failure: 'timeout' })
  })

  it('stops after the runner retries a stalled candidate once', async () => {
    const exec = vi.fn(async () => {
      throw new StallError('stalled', null, '', { killed: true })
    })
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec })
    expect(exec).toHaveBeenCalledTimes(2)
    expect(run).toMatchObject({ error: 'stalled' })
  })

  it('does not retry a run whose candidates hit a usage limit', async () => {
    const exec = vi.fn(async () => {
      throw new ExecError(
        'claude exited with 1',
        1,
        JSON.stringify({
          type: 'result',
          is_error: true,
          api_error: 'usage_limit_reached',
          result: "You've hit your weekly limit · resets Dec 4, 11pm (America/Los_Angeles)",
        }),
        null,
      )
    })
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec })
    expect(exec).toHaveBeenCalledOnce()
    expect(run).toMatchObject({
      error: 'claude usage limit reached; resets Dec 4, 11pm (America/Los_Angeles)',
    })
    expect(run.failedAttempts).toHaveLength(1)
  })

  it('records a crashed run without usage', async () => {
    const exec = vi.fn(async () => {
      throw new Error('claude crashed')
    })
    const run = await runEvidenceModel(INPUT, { ...OPTIONS, exec })
    expect(run).toMatchObject({ error: 'claude crashed' })
    expect(run.failedAttempts.map((attempt) => attempt.usage)).toEqual([null, null])
  })
})
