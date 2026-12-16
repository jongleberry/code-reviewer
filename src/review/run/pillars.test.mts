import { fakeExec } from '../../harness/codex-fake-io.mts'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StallError, ExecError, type Exec } from '../benchmark/exec.mts'
import type { Pillar } from '../pillar-name.mts'
import { resolveModelPlan } from '../models.mts'
import { buildReviewContext } from './review-context.mts'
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

function setup(exec: Exec, overrides: Partial<PillarsInput> = {}) {
  const out = mkdtempSync(join(tmpdir(), 'pillars-'))
  dirs.push(out)
  const input: PillarsInput = {
    pillars: [
      { pillar: 'rules', model: 'sonnet' },
      { pillar: 'correctness', model: 'sonnet' },
      { pillar: 'history', model: 'haiku' },
    ],
    tree: '/tree',
    run: { out, sinceSha: null, hasRules: true },
    mode: 'full',
    jobs: 2,
    contract: 'CONTRACT',
    runText: SHIPPED_RUN_TEXT,
    readPillar: (pillar: Pillar) => `PILLAR ${pillar}`,
    skills: ['skills:documentation'],
    settings: { enabledPlugins: {} },
    exec,
    ...overrides,
  }
  return { out, input }
}

const promptOf = (call: unknown[]) => (call[1] as string[])[1] as string
const forPillar = (exec: ReturnType<typeof vi.fn>, pillar: string) =>
  exec.mock.calls.filter((call) => promptOf(call).includes(`PILLAR ${pillar}`))

describe('runPillars', () => {
  it('runs each pillar in the checkout and saves its findings, skills, and usage', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) =>
      answer([finding(`from ${args[args.indexOf('--model') + 1]}`)]),
    )
    const { out, input } = setup(exec)
    const results = await runPillars(input)
    expect(results.map((result) => [result.pillar, result.model])).toEqual([
      ['rules', 'sonnet'],
      ['correctness', 'sonnet'],
      ['history', 'haiku'],
    ])
    expect(results[2]?.findings[0]).toMatchObject({ pillar: 'history', title: 'from haiku' })
    expect(results[0]?.usage?.costUsd).toBe(0.5)
    const saved = JSON.parse(readFileSync(join(out, 'pillars', 'rules.json'), 'utf8'))
    expect(saved).toMatchObject({
      pillar: 'rules',
      model: 'sonnet',
      skills: [],
      failedAttempts: [],
    })
    const [command, args, options] = exec.mock.calls[0] as unknown as [
      string,
      string[],
      { cwd: string; timeoutMs: number },
    ]
    expect(command).toBe('claude')
    expect(options.cwd).toBe('/tree')
    expect(args[args.indexOf('--effort') + 1]).toBe('medium')
    expect(args[args.indexOf('--add-dir') + 1]).toBe(out)
    expect(args).toContain('--settings')
    expect(promptOf(exec.mock.calls[0] as unknown[])).toContain('call the Skill tool')
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob,Agent,Skill')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Grep,Glob,Agent,Skill')
  })

  it('lets Codex find an unselected skill required by AGENTS.md without changing Claude inputs', async () => {
    const exec = vi.fn(async (command: string, args: string[]) => {
      if (command === 'claude') return answer([])
      writeFileSync(args[args.indexOf('-o') + 1] as string, JSON.stringify({ findings: [] }))
      return ''
    })
    const plan = resolveModelPlan(undefined, {
      'pillar.design': [{ harness: 'codex', model: 'gpt-5', readsOutsideCheckout: true }],
    })
    const skills = ['team:sample-rules']
    const { out, input } = setup(exec, {
      pillars: [
        { pillar: 'design', model: 'sonnet' },
        { pillar: 'rules', model: 'sonnet' },
      ],
      models: { plan },
      skills,
    })
    const repo = join(out, 'rules', 'repo')
    mkdirSync(repo, { recursive: true })
    writeFileSync(join(repo, 'AGENTS.md'), 'Load team:sample-prose.')
    const installPath = fileURLToPath(new URL('../context/fixtures/plugin', import.meta.url))
    const context = await buildReviewContext({
      steps: {
        exec: async (_, args) => (args.includes('--name-only') ? 'a.ts' : ''),
        rulePlugins: ['team'],
      },
      options: { out, tree: input.tree, repo: 'o/r', pr: 1 },
      prepared: { baseSha: 'b', headSha: 'h' },
      installs: [
        { name: 'team', installPath },
        { name: 'disabled', installPath },
      ],
      skillChoice: { selected: skills },
    })
    const text = readFileSync(context.file as string, 'utf8')
    expect(text).toContain('Load team:sample-prose.')
    expect(text).not.toContain('### team:sample-prose')
    await runPillars({ ...input, contextFile: context.file })
    const index = join(out, 'rule-skills', 'INDEX.md')
    const argsFor = (name: string) => exec.mock.calls.find(([command]) => command === name)?.[1]
    expect(argsFor('codex')?.at(-1)).toContain(index)
    expect(argsFor('claude')?.[1]).not.toContain(index)
    const contents = readFileSync(index, 'utf8')
    expect(contents).toContain('team:sample-rules (selected)')
    expect(contents).not.toContain('disabled:')
    const file = join(out, 'rule-skills', 'team', 'prose-skill', 'SKILL.md')
    expect(contents).toContain(`team:sample-prose: ${file}`)
    expect(readFileSync(file, 'utf8')).toContain('# Gizmo design')
  })

  it('keeps the friction a pillar reported, checked, and nothing for one that reported none', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) =>
      JSON.stringify({
        type: 'result',
        structured_output: {
          findings: [],
          ...(args[1]?.includes('PILLAR rules')
            ? { friction: [{ kind: 'rule-conflict', what: 'AGENTS.md and CLAUDE.md disagree.' }] }
            : {}),
        },
      }),
    )
    const { out, input } = setup(exec)
    const results = await runPillars(input)
    expect(results[0]?.friction).toEqual([
      { kind: 'rule-conflict', what: 'AGENTS.md and CLAUDE.md disagree.' },
    ])
    expect(results[1]).not.toHaveProperty('friction')
    const saved = JSON.parse(readFileSync(join(out, 'pillars', 'rules.json'), 'utf8'))
    expect(saved.friction).toHaveLength(1)
  })

  it('saves the files each pillar opened and the searches it ran', async () => {
    const use = (id: string, name: string, input: object) =>
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id, name, input }] },
      })
    const done = (id: string) =>
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: false }] },
      })
    const stream = [
      use('r1', 'Read', { file_path: '/run/diff/0001.patch' }),
      done('r1'),
      use('g1', 'Grep', { pattern: 'enqueue' }),
      done('g1'),
      answer([]),
    ].join('\n')
    const { out, input } = setup(vi.fn(async () => stream))
    await runPillars(input)
    const saved = JSON.parse(readFileSync(join(out, 'pillars', 'correctness.json'), 'utf8'))
    expect(saved.reads).toEqual(['/run/diff/0001.patch'])
    expect(saved.searches).toEqual(['enqueue'])
  })

  it('tells only the rules pillar to load the selected skills', async () => {
    const exec = vi.fn(async (_command: string, _args: string[]) => answer([]))
    await runPillars(setup(exec).input)
    const forced = (pillar: string) =>
      forPillar(exec, pillar).some((call) => promptOf(call).includes('call the Skill tool once'))
    expect(forced('rules')).toBe(true)
    expect(forced('correctness')).toBe(false)
    expect(forced('history')).toBe(false)
  })

  it('withholds raw Git from history without a checkout', async () => {
    const exec = vi.fn(async (_command: string, _args: string[]) => answer([]))
    await runPillars(setup(exec).input)
    const args = (forPillar(exec, 'history')[0] as unknown as [string, string[]])[1]
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob,Agent,Skill')
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Grep,Glob,Agent,Skill')
  })

  describe('web references', () => {
    const web = {
      sources: [{ name: 'aws', description: 'AWS docs', domains: ['docs.aws.amazon.com'] }],
      guidance: 'WEB RULES',
    }
    const argsOf = async (overrides: Partial<PillarsInput>) => {
      const exec = vi.fn(async (_command: string, _args: string[]) => answer([]))
      await runPillars(setup(exec, overrides).input)
      return exec
    }
    const normal = (exec: ReturnType<typeof vi.fn>) =>
      JSON.stringify(exec.mock.calls).replace(/pillars-[A-Za-z0-9]+/gu, 'RUN')
    const flag = (call: unknown, name: string) => {
      const args = (call as [string, string[]])[1]
      return args[args.indexOf(name) + 1]
    }

    it('gives only correctness the block, WebFetch for the domains, and no settings file', async () => {
      const exec = await argsOf({ web })
      const [call] = forPillar(exec, 'correctness')
      expect(promptOf(call as unknown[])).toContain(
        `PILLAR correctness\n\n## References\n\nYou have the WebFetch tool for these hosts only`,
      )
      expect(promptOf(call as unknown[])).toContain('WEB RULES')
      expect(flag(call, '--tools')).toBe('Read,Grep,Glob,Agent,Skill,WebFetch')
      expect(flag(call, '--allowedTools')).toBe(
        'Read,Grep,Glob,Agent,Skill,WebFetch(domain:docs.aws.amazon.com)',
      )
      expect(flag(call, '--setting-sources')).toBe('')
      for (const pillar of ['rules', 'history']) {
        const [call] = forPillar(exec, pillar)
        expect(promptOf(call as unknown[])).not.toContain('References')
        expect(flag(call, '--allowedTools')).not.toContain('WebFetch')
      }
      expect(flag(forPillar(exec, 'rules')[0], '--setting-sources')).toBe('user')
    })

    it('omits references for a trusted Codex correctness step', async () => {
      const exec = fakeExec('{"findings":[]}')
      const plan = resolveModelPlan(undefined, {
        'pillar.correctness': [
          { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true, webAccess: true },
        ],
      })
      const { input } = setup(exec, {
        web,
        models: { plan, codexWeb: 'trusted' },
        pillars: [{ pillar: 'correctness', model: 'sonnet' }],
      })
      await runPillars(input)
      const args = exec.mock.calls[0]?.[1]
      expect(args).toContain('permissions.reviewer.network.enabled=false')
      expect(args?.at(-1)).not.toContain('WEB RULES')
      expect(args?.at(-1)).not.toContain('read-only shell requests')
    })

    it('runs correctness offline without telling the model to fetch references', async () => {
      const exec = vi.fn(async (_command: string, _args: string[]) =>
        JSON.stringify({ structuredOutput: { findings: [finding('Lost update')] } }),
      )
      const plan = resolveModelPlan(undefined, {
        'pillar.correctness': [{ harness: 'grok', model: 'grok-4' }],
      })
      const { input } = setup(exec, {
        web,
        models: { plan },
        pillars: [{ pillar: 'correctness', model: 'sonnet' }],
      })
      const [result] = await runPillars(input)
      expect(result?.ran).toMatchObject({ harness: 'grok', webOmitted: true })
      expect(result?.findings[0]?.title).toBe('Lost update')
      expect(exec.mock.calls[0]?.[1][1]).toContain('PILLAR correctness')
      expect(exec.mock.calls[0]?.[1][1]).not.toContain('WEB RULES')
    })

    it('changes no prompt or flag when none is configured', async () => {
      const plain = await argsOf({})
      const empty = await argsOf({ web: { sources: [], guidance: 'X' } })
      expect(normal(empty)).toBe(normal(plain))
      expect(normal(plain)).not.toContain('WebFetch')
    })
  })

  it('keeps the cost of an answer that fails validation', async () => {
    let tries = 0
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if ((args[1] as string).includes('PILLAR rules')) {
        tries += 1
        if (tries === 1) return answer([{ ...finding('x'), title: '' }], 0.25)
      }
      return answer([])
    })
    const results = await runPillars(setup(exec).input)
    expect(results[0]?.error).toBeUndefined()
    expect(results[0]?.failedAttempts).toHaveLength(1)
    expect(results[0]?.failedAttempts[0]?.usage?.costUsd).toBe(0.25)
  })

  it('uses low effort for a light plan and omits plugin settings when unknown', async () => {
    const exec = vi.fn(async () => answer([]))
    const { input } = setup(exec, { mode: 'light' })
    const { settings: _settings, ...withoutSettings } = input
    await runPillars(withoutSettings)
    const args = (exec.mock.calls[0] as unknown as [string, string[]])[1]
    expect(args[args.indexOf('--effort') + 1]).toBe('low')
    expect(args).toContain('{"advisorModel":""}')
  })

  it('never runs more than `jobs` pillars at once', async () => {
    let active = 0
    let peak = 0
    const exec: Exec = async () => {
      active += 1
      peak = Math.max(peak, active)
      await Promise.resolve()
      await Promise.resolve()
      active -= 1
      return answer([])
    }
    await runPillars(setup(exec, { jobs: 2 }).input)
    expect(peak).toBe(2)
  })

  it('keeps the first crash when a pillar retries after both candidates fail', async () => {
    const plan = resolveModelPlan(undefined, {
      'pillar.rules': [
        { harness: 'claude', model: 'a' },
        { harness: 'claude', model: 'b' },
      ],
    })
    let calls = 0
    const exec: Exec = async (_, args) => {
      if (args[1]?.includes('PILLAR rules') && ++calls <= 2)
        throw new ExecError('crash', 1, '', null)
      return answer([])
    }
    const [rules] = await runPillars(setup(exec, { models: { plan } }).input)
    expect(rules?.ran).toMatchObject({ model: 'a', skipped: [{ model: 'a', failure: 'crash' }] })
    expect(rules?.error).toBeUndefined()
  })

  it('retries a failed pillar once and keeps the cost of the failed attempt', async () => {
    let tries = 0
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if ((args[1] as string).includes('PILLAR rules')) {
        tries += 1
        if (tries === 1) throw new Error('claude crashed')
      }
      return answer([])
    })
    const results = await runPillars(setup(exec).input)
    expect(forPillar(exec, 'rules')).toHaveLength(2)
    expect(results[0]?.error).toBeUndefined()
    expect(results[0]?.failedAttempts).toEqual([{ error: 'claude crashed', usage: null }])
  })

  it('does not retry a stalled candidate', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if ((args[1] as string).includes('PILLAR history'))
        throw new StallError('stalled', null, '', { killed: true })
      return answer([])
    })
    const results = await runPillars(setup(exec).input)
    expect(forPillar(exec, 'history')).toHaveLength(1)
    expect(results[2]?.error).toBe('stalled')
  })

  it('does not retry a pillar whose candidates hit a usage limit', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if ((args[1] as string).includes('PILLAR history')) {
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
      }
      return answer([])
    })
    const results = await runPillars(setup(exec).input)
    expect(forPillar(exec, 'history')).toHaveLength(1)
    expect(results[2]).toMatchObject({
      error: 'claude usage limit reached; resets Dec 4, 11pm (America/Los_Angeles)',
    })
    expect(results[2]?.failedAttempts).toHaveLength(1)
  })

  it('records the error after the retry fails too', async () => {
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if ((args[1] as string).includes('PILLAR history')) return 'not json'
      return answer([])
    })
    const { out, input } = setup(exec)
    const results = await runPillars(input)
    expect(forPillar(exec, 'history')).toHaveLength(2)
    const history = results[2]
    expect(history).toMatchObject({
      pillar: 'history',
      findings: [],
      usage: null,
      error: 'Pillar run did not print JSON.',
    })
    expect(history?.failedAttempts).toHaveLength(2)
    expect(JSON.parse(readFileSync(join(out, 'pillars', 'history.json'), 'utf8')).error).toBe(
      'Pillar run did not print JSON.',
    )
  })
})

describe('runPillars staggering', () => {
  const planned = [
    { pillar: 'rules' as const, model: 'sonnet' as const },
    { pillar: 'history' as const, model: 'haiku' as const },
    { pillar: 'design' as const, model: 'sonnet' as const },
    { pillar: 'correctness' as const, model: 'sonnet' as const },
  ]

  it('starts only the first pillar of each prompt-cache prefix at once, the rest after the wait', async () => {
    vi.useFakeTimers()
    try {
      const started: string[] = []
      const exec = vi.fn(async (_command: string, args: string[]) => {
        started.push(/PILLAR (\w+)/.exec(args[1] as string)?.[1] as string)
        return answer([])
      })
      const web = {
        sources: [{ name: 'x', description: 'X', domains: ['x.example.com'] }],
        guidance: 'W',
      }
      const { input } = setup(exec, { pillars: planned, jobs: 4, staggerMs: 3000, web })
      const done = runPillars(input)
      await vi.advanceTimersByTimeAsync(2999)
      // rules and design share a grant; history has a shell and correctness has the web.
      expect(started.toSorted()).toEqual(['correctness', 'history', 'rules'])
      await vi.advanceTimersByTimeAsync(1)
      await done
      expect(started.toSorted()).toEqual(['correctness', 'design', 'history', 'rules'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('groups by the model a --model override resolves to, not the planned one', async () => {
    vi.useFakeTimers()
    try {
      const started: string[] = []
      const exec = vi.fn(async (_command: string, args: string[]) => {
        started.push(/PILLAR (\w+)/.exec(args[1] as string)?.[1] as string)
        return answer([])
      })
      const plan = resolveModelPlan(undefined, {
        'pillar.rules': [{ harness: 'claude', model: 'opus' }],
      })
      const { input } = setup(exec, {
        pillars: [planned[0], planned[2]] as PillarsInput['pillars'],
        jobs: 4,
        staggerMs: 3000,
        models: { plan },
      })
      const done = runPillars(input)
      await vi.advanceTimersByTimeAsync(0)
      // Both are planned on sonnet, but rules resolves to opus, so design has no leader to wait for.
      expect(started.toSorted()).toEqual(['design', 'rules'])
      await vi.advanceTimersByTimeAsync(3000)
      await done
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts every pillar together when no wait is set', async () => {
    const exec = vi.fn(async (_command: string, _args: string[]) => answer([]))
    const { input } = setup(exec, { pillars: planned, jobs: 4 })
    await runPillars(input)
    expect(exec).toHaveBeenCalledTimes(4)
  })

  it('sends the contract as the system prompt, not in the prompt', async () => {
    const exec = vi.fn(async (_command: string, _args: string[]) => answer([]))
    await runPillars(setup(exec).input)
    for (const call of exec.mock.calls) {
      const args = call[1] as string[]
      expect(args[args.indexOf('--append-system-prompt') + 1]).toBe('CONTRACT')
      expect(args[1]).not.toContain('CONTRACT')
    }
  })
})
