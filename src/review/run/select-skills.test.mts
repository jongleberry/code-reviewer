import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

import { ExecError, type Exec } from '../benchmark/exec.mts'
import { ranRows, renderRan } from './report-models.mts'
import { CEILING_REACHED, createStepWatch } from '../step-watch.mts'
import { resolveModelPlan } from '../models.mts'
import { DEFAULT_RULE_PLUGINS, type PluginInstall } from '../plugins.mts'
import {
  SKILL_AND_TARGET_SELECTION_SCHEMA,
  SKILL_SELECTION_SCHEMA,
  TARGET_ONLY_SELECTION_SCHEMA,
  buildSelectionPrompt,
  listRuleSkillFiles,
  listRuleSkills,
  selectSkills,
} from './select-skills.mts'

const path = (name: string) => fileURLToPath(new URL(`./fixtures/plugins/${name}`, import.meta.url))
const INSTALLS: PluginInstall[] = [
  { name: 'ratchet-workflows', installPath: path('skills') },
  { name: 'no-mistakes-rules', installPath: path('no-mistakes-rules') },
  { name: 'other', installPath: path('other') },
]

const answer = (skills: unknown) =>
  JSON.stringify({ type: 'result', total_cost_usd: 0.01, structured_output: { skills } })

describe('listRuleSkills', () => {
  it('reads name and description from the rule plugins only, naming each plugin:skill', () => {
    expect(listRuleSkills(INSTALLS, DEFAULT_RULE_PLUGINS)).toEqual([
      { name: 'no-mistakes-rules:git-rules', description: 'Rules for git and pull requests.' },
      {
        name: 'no-mistakes-rules:typescript-rules',
        description: 'MUST NOT rules for TypeScript and Node.js. Use when writing TS.',
      },
      { name: 'ratchet-workflows:bare', description: '' },
      { name: 'ratchet-workflows:documentation', description: 'Decide what belongs in docs.' },
    ])
  })

  it('also gives the absolute SKILL.md path of each skill', () => {
    expect(listRuleSkillFiles(INSTALLS, ['no-mistakes-rules']).map((skill) => skill.file)).toEqual([
      path('no-mistakes-rules/skills/git-rules/SKILL.md'),
      path('no-mistakes-rules/skills/typescript-rules/SKILL.md'),
    ])
  })

  it('skips a SKILL.md that cannot be read and says so when asked, else throws', () => {
    const installs = [
      {
        name: 'broken',
        installPath: fileURLToPath(new URL('../context/fixtures/unreadable', import.meta.url)),
      },
    ]
    const unreadable: string[] = []
    expect(listRuleSkillFiles(installs, ['broken'], unreadable)).toEqual([])
    expect(unreadable).toHaveLength(1)
    expect(unreadable[0]).toContain('broken:broken could not be read')
    expect(() => listRuleSkillFiles(installs, ['broken'])).toThrow()
  })

  it('lists the skills of the configured plugins only', () => {
    expect(listRuleSkills(INSTALLS, ['no-mistakes-rules']).map((skill) => skill.name)).toEqual([
      'no-mistakes-rules:git-rules',
      'no-mistakes-rules:typescript-rules',
    ])
    expect(listRuleSkills(INSTALLS, [])).toEqual([])
  })

  it('offers nothing for a plugin that is not installed or has no skills directory', () => {
    expect(listRuleSkills([], DEFAULT_RULE_PLUGINS)).toEqual([])
    expect(
      listRuleSkills(
        [{ name: 'ratchet-workflows', installPath: path('missing') }],
        DEFAULT_RULE_PLUGINS,
      ),
    ).toEqual([])
  })
})

describe('selectSkills', () => {
  const skills = listRuleSkills(INSTALLS, DEFAULT_RULE_PLUGINS)
  const base = { title: 'Add widget', index: '- a.ts', skills, cwd: '/tree' }

  it('asks for effort even without rule plugins or targets', async () => {
    const exec = vi
      .fn<Exec>()
      .mockResolvedValue(
        JSON.stringify({ type: 'result', structured_output: { sqlEffort: 'keep' } }),
      )
    const choice = await selectSkills({
      ...base,
      rulePlugins: [],
      skills: [],
      sql: { generatedPaths: [], rules: '/rules/sgconfig.yml', patch: '/out/diff.patch' },
      exec,
    })
    expect(choice.sqlEffort).toBe('keep')
    const args = exec.mock.calls[0]![1]
    expect(args[args.indexOf('--max-turns') + 1]).toBe('4')
    const prompt = exec.mock.calls[0]![1][1]
    expect(prompt).toContain(
      "When unsure, run ast-grep scan --config '/rules/sgconfig.yml' -- on the changed files",
    )
    expect(prompt).toContain('builds or alters SQL in code')
    expect(prompt).toContain('Choose high effort')
    expect(buildSelectionPrompt(base.title, base.index, skills)).not.toContain('SQL in code')
  })

  it('lets a Grok-only selector judge SQL from the diff without a shell grant', async () => {
    const plan = resolveModelPlan(undefined, { select: [{ harness: 'grok', model: 'grok-x' }] })
    const exec = vi
      .fn<Exec>()
      .mockResolvedValue(JSON.stringify({ structuredOutput: { skills: [], sqlEffort: 'high' } }))
    const choice = await selectSkills({
      ...base,
      models: { plan },
      exec,
      sql: { rules: '/rules/sgconfig.yml', patch: '/out/diff.patch', generatedPaths: [] },
    })
    expect(choice.sqlEffort).toBe('high')
    expect(exec.mock.calls[0]![1][1]).toContain('builds or alters SQL')
    expect(exec.mock.calls[0]![1][1]).not.toContain('ast-grep scan')
  })

  it('rejects a missing SQL decision when requested', async () => {
    const choice = await selectSkills({
      ...base,
      sql: { generatedPaths: [], rules: '/rules.yml', patch: '/out/diff.patch' },
      exec: async () => answer([]),
    })
    expect(choice.error).toBe('No SQL effort returned.')
  })

  it('asks Haiku with no tools and keeps only offered names, once each', async () => {
    const exec = vi.fn(async () =>
      answer(['ratchet-workflows:documentation', 'made:up', 'ratchet-workflows:documentation', 7]),
    )
    const settings = { enabledPlugins: { 'ratchet-workflows@m': true } }
    const choice = await selectSkills({ ...base, settings, exec })
    expect(choice.selected).toEqual(['ratchet-workflows:documentation'])
    expect(choice.available).toBe(4)
    expect(choice.usage?.costUsd).toBe(0.01)
    expect(choice.error).toBeUndefined()
    const [command, args, options] = exec.mock.calls[0] as unknown as [
      string,
      string[],
      { cwd: string; timeoutMs: number },
    ]
    expect(command).toBe('claude')
    expect(args[args.indexOf('--model') + 1]).toBe('haiku')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
    expect(JSON.parse(args[args.indexOf('--settings') + 1] as string)).toEqual({
      ...settings,
      advisorModel: '',
    })
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1] as string)).toEqual(
      SKILL_SELECTION_SCHEMA,
    )
    expect(args[1]).toBe(buildSelectionPrompt('Add widget', '- a.ts', skills))
    expect(options.cwd).toBe('/tree')
    expect(options.timeoutMs).toBeGreaterThan(0)
  })

  it('lists every skill with its description and clips a long index', () => {
    expect(buildSelectionPrompt('T', 'i', skills)).not.toContain('## Diff excerpt')
    expect(buildSelectionPrompt('T', 'i', skills, '+added line')).toContain(
      '## Diff excerpt\n\n+added line',
    )
    const prompt = buildSelectionPrompt('T', 'x'.repeat(30_000), skills)
    expect(prompt).toContain('- ratchet-workflows:documentation: Decide what belongs in docs.')
    expect(prompt).toContain('Pull request title: T')
    expect(prompt.length).toBeLessThan(26_000)
  })

  it('continues with no selection and records the error when the call fails', async () => {
    const failing = vi.fn(async () => {
      throw new ExecError(
        'claude exited with 1',
        1,
        JSON.stringify({ type: 'result', subtype: 'error_max_turns', total_cost_usd: 0.2 }),
        undefined,
      )
    })
    const choice = await selectSkills({ ...base, exec: failing })
    expect(choice.selected).toEqual([])
    expect(failing).toHaveBeenCalledTimes(2)
    expect(choice.error).toContain('error_max_turns')
    expect(choice.usage?.costUsd).toBe(0.4)
  })

  it.each(['first', 'last', 'absent'])(
    'keeps the usage limit and reset when a shell without consent is %s',
    async (position) => {
      const event = {
        type: 'result',
        subtype: 'success',
        is_error: true,
        api_error_status: 429,
        api_error: 'usage_limit_reached',
        result: "You've hit your weekly limit · resets Dec 4, 11pm (America/Los_Angeles)",
      }
      const limited = vi.fn(async () => {
        throw new ExecError('claude exited with 1', 1, JSON.stringify(event), undefined)
      })
      const codex = { harness: 'codex', model: 'm', readsOutsideCheckout: true as const }
      const claude = { harness: 'claude', model: 'haiku' }
      const select =
        position === 'absent' ? [claude] : position === 'first' ? [codex, claude] : [claude, codex]
      const plan = resolveModelPlan({ steps: { select } })
      const choice = await selectSkills({ ...base, models: { plan }, exec: limited })
      expect(limited).toHaveBeenCalledOnce()
      expect(choice.error).toBe(
        'claude usage limit reached; resets Dec 4, 11pm (America/Los_Angeles)',
      )
      expect(choice.ran).toMatchObject({
        harness: 'claude',
        ...(position === 'absent'
          ? {}
          : { skipped: [{ harness: 'codex', why: expect.stringContaining('noToolsShell') }] }),
        failure: 'usage_limit',
        usageLimit: { resetText: 'Dec 4, 11pm (America/Los_Angeles)' },
      })
    },
  )

  it('tries again when an earlier candidate failed for another reason than the usage limit', async () => {
    const plan = resolveModelPlan(undefined, {
      select: [
        { harness: 'claude', model: 'haiku' },
        { harness: 'claude', model: 'sonnet' },
      ],
    })
    const limited = JSON.stringify({
      type: 'result',
      is_error: true,
      api_error: 'usage_limit_reached',
      result: "You've hit your weekly limit",
    })
    let haikuCalls = 0
    const exec = vi.fn(async (_command: string, args: string[]) => {
      if (args[args.indexOf('--model') + 1] === 'sonnet') {
        throw new ExecError('claude exited with 1', 1, limited, undefined)
      }
      haikuCalls += 1
      if (haikuCalls === 1) throw new ExecError('claude exited with 1', 1, '', undefined)
      return answer(['ratchet-workflows:documentation'])
    })
    const choice = await selectSkills({ ...base, models: { plan }, exec })
    expect(choice.selected).toEqual(['ratchet-workflows:documentation'])
    expect(choice.error).toBeUndefined()
  })

  it('keeps the first model when the cost ceiling prevents the retry from starting', async () => {
    const plan = resolveModelPlan({ steps: { select: [{ harness: 'claude', model: 'haiku' }] } })
    const watch = createStepWatch({ now: () => 0, ceilingUsd: 0.01 })
    const exec = vi.fn(async () => answer('invalid'))
    const choice = await selectSkills({ ...base, models: { plan, watch }, exec })
    expect(exec).toHaveBeenCalledOnce()
    expect(choice.error).toContain(CEILING_REACHED)
    expect(choice.ran).toEqual({ harness: 'claude', model: 'haiku', waitedMs: 0 })
  })

  it('shows the first selection pass and its skipped candidates when Claude wins the retry', async () => {
    const plan = resolveModelPlan(undefined, {
      select: [
        { harness: 'claude', model: 'haiku' },
        { harness: 'codex', model: 'm', readsOutsideCheckout: true, noToolsShell: true },
      ],
    })
    const exec = vi
      .fn<Exec>()
      .mockRejectedValueOnce(new ExecError('claude failed', 1, '', undefined))
      .mockRejectedValueOnce(new ExecError('private stderr', 7, '', undefined))
      .mockResolvedValueOnce(answer(['ratchet-workflows:documentation']))
    const choice = await selectSkills({ ...base, models: { plan }, exec })
    const [, table, notes] = renderRan(
      ranRows({ skillSelection: choice, pillars: [], verifier: undefined }),
    )
    expect(table).toContain('| selection | claude | haiku | 0s | — |')
    expect(notes).toBe(
      [
        '- selection: skipped claude haiku: crash',
        '- selection: skipped codex m: codex failed (crash, exit 7) (No-tools restriction unenforced)',
      ].join('\n'),
    )
  })

  it('tries a failed call once more and uses the second answer', async () => {
    let calls = 0
    const flaky = async () => {
      calls += 1
      if (calls === 1) throw new ExecError('claude exited with 1', 1, '', undefined)
      return answer(['ratchet-workflows:documentation'])
    }
    const choice = await selectSkills({ ...base, exec: flaky })
    expect(choice.error).toBeUndefined()
    expect(choice.selected).toEqual(['ratchet-workflows:documentation'])
  })

  it('records an answer without a skills list', async () => {
    const choice = await selectSkills({ ...base, exec: async () => answer('none') })
    expect(choice).toMatchObject({ selected: [], error: 'No skills returned.' })
  })

  it('skips the call when no rule skills are installed', async () => {
    const exec = vi.fn(async () => answer([]))
    const choice = await selectSkills({ ...base, skills: [], exec })
    expect(choice).toEqual({
      selected: [],
      available: 0,
      error: 'No rule skills are installed.',
      usage: null,
    })
    expect(exec).not.toHaveBeenCalled()
  })

  it('selects nothing and calls no model when no rule plugins are configured', async () => {
    const exec = vi.fn(async () => answer(['ratchet-workflows:documentation']))
    const choice = await selectSkills({ ...base, skills: [], rulePlugins: [], exec })
    expect(choice).toEqual({ selected: [], available: 0, usage: null })
    expect(exec).not.toHaveBeenCalled()
  })

  it('still fails when configured plugins yield no skills', async () => {
    const exec = vi.fn(async () => answer([]))
    const choice = await selectSkills({
      ...base,
      skills: [],
      rulePlugins: ['ratchet-workflows'],
      exec,
    })
    expect(choice.error).toBe('No rule skills are installed.')
    expect(exec).not.toHaveBeenCalled()
  })

  it('runs without plugin settings when none are given', async () => {
    const exec = vi.fn(async () => answer([]))
    await selectSkills({ ...base, exec })
    expect((exec.mock.calls[0] as unknown as [string, string[]])[1]).toContain(
      '{"advisorModel":""}',
    )
  })

  it('offers targets by name and when, uses the extended schema, ignores unknown names, and degrades when targets is absent', async () => {
    const targets = [{ name: 'unneeded-concurrency-guard', when: 'Adds a lock or CAS guard.' }]
    const exec = vi.fn(async () =>
      JSON.stringify({
        type: 'result',
        total_cost_usd: 0.01,
        structured_output: {
          skills: ['ratchet-workflows:documentation'],
          targets: ['unneeded-concurrency-guard', 'made-up', 'unneeded-concurrency-guard', 9],
        },
      }),
    )
    const choice = await selectSkills({ ...base, targets, exec })
    expect(choice.selected).toEqual(['ratchet-workflows:documentation'])
    expect(choice.targets).toEqual(['unneeded-concurrency-guard'])
    const args = (exec.mock.calls[0] as unknown as [string, string[]])[1]
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1] as string)).toEqual(
      SKILL_AND_TARGET_SELECTION_SCHEMA,
    )
    expect(args[1]).toContain('## Targeted checks')
    expect(args[1]).toContain('- unneeded-concurrency-guard: Adds a lock or CAS guard.')

    const missing = await selectSkills({ ...base, targets, exec: async () => answer([]) })
    expect(missing.error).toBeUndefined()
    expect(missing.targets).toEqual([])
  })

  it('makes a target-only call when rulePlugins is empty and targets are offered', async () => {
    const targets = [{ name: 'unneeded-concurrency-guard', when: 'Adds a lock or CAS guard.' }]
    const exec = vi.fn(async () =>
      JSON.stringify({
        type: 'result',
        total_cost_usd: 0.01,
        structured_output: { targets: ['unneeded-concurrency-guard', 'bogus'] },
      }),
    )
    const choice = await selectSkills({ ...base, skills: [], rulePlugins: [], targets, exec })
    expect(exec).toHaveBeenCalledOnce()
    expect(choice).toMatchObject({
      selected: [],
      targets: ['unneeded-concurrency-guard'],
      available: 0,
    })
    const args = (exec.mock.calls[0] as unknown as [string, string[]])[1]
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1] as string)).toEqual(
      TARGET_ONLY_SELECTION_SCHEMA,
    )
    expect(args[1]).toContain('## Targeted checks')
    expect(args[1]).not.toContain('## Installed rule skills')
  })
})
