import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stageRuleSources, ruleSummary } from '../rules/stage.mts'
import type { RuleReader } from '../rules/reader.mts'
import type { Exec } from '../benchmark/exec.mts'
import type { PluginInfo } from '../plugins.mts'
import type { ReviewPlan } from '../plan.mts'
import { resolveModelPlan } from '../models.mts'
import { rerenderReport } from './report-file.mts'
import { runReview, type ReviewSteps } from './review.mts'
import { DEFAULT_RULE_PLUGINS } from '../plugins.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const PLAN: ReviewPlan = {
  upToDate: false,
  mode: 'full',
  effort: 'high',
  sinceSha: null,
  pillars: [{ pillar: 'rules', model: 'sonnet' }],
  verifierModel: 'opus',
  skipped: [],
  reasons: [],
}
const result = (structured: unknown) =>
  JSON.stringify({ type: 'result', total_cost_usd: 0, num_turns: 1, structured_output: structured })

const SKILLS = { name: 'ratchet-workflows', installPath: fixture('plugins/skills') }
const WITH_SKILLS: PluginInfo = {
  enabled: [
    { id: 'ratchet-workflows@m', version: '1' },
    { id: 'no-mistakes-rules@m', version: '1' },
  ],
  installs: [SKILLS],
}

/** Runs a review with fake harnesses; returns the outcome, the run directory and the Claude arguments. */
async function run(
  rulePlugins: readonly string[],
  plugins: PluginInfo,
  models?: ReviewSteps['models'],
  selected = ['ratchet-workflows:documentation'],
  reader: RuleReader = {
    label: 'base',
    list: async () => ['src/AGENTS.md', '.no-mistakes/rules/test.yml'],
    read: async (path) =>
      path === 'src/AGENTS.md' ? 'Keep exports typed.'.padEnd(38_230) : 'policy: sample',
  },
  readSkill: boolean | 'excerpt' = false,
) {
  const out = mkdtempSync(join(tmpdir(), 'review-rules-'))
  dirs.push(out)
  const seen: string[][] = []
  let codexCalls = 0
  let codexPrompt: string | undefined
  const exec: Exec = async (command, args, options) => {
    if (command === 'git') return ''
    if (command === 'codex') {
      codexCalls += 1
      codexPrompt = options?.stdin
      writeFileSync(args[args.indexOf('-o') + 1] as string, JSON.stringify({ findings: [] }))
      const context = readSkill
        ? join(out, 'rule-skills', 'ratchet-workflows', 'skill-0', 'SKILL.md')
        : join(out, 'review-context.md')
      if (!readSkill) writeFileSync(context, 'é\n')
      const cut = readFileSync(
        new URL('../../harness/fixtures/codex-elision.txt', import.meta.url),
        'utf8',
      )
      const excerpt = readSkill === 'excerpt'
      return [excerpt ? 'name: skill-0\n' : readFileSync(context, 'utf8'), '', cut]
        .map((output, i) =>
          JSON.stringify({
            type: 'item.completed',
            item: {
              type: 'command_execution',
              command:
                i === 0
                  ? `/bin/bash -lc '${excerpt ? 'sed -n 2p' : 'cat'} ${context}'`
                  : `cat file${i}`,
              aggregated_output: output,
              exit_code: 0,
            },
          }),
        )
        .join('\n')
    }
    seen.push(args)
    if (args[args.indexOf('--tools') + 1] === '') {
      return result({ skills: selected })
    }
    if ((args[1] as string).includes('VERIFIER prompt text')) {
      return result({ summary: 's', pullRequestSummary: 'p', findings: [] })
    }
    return result({ findings: [] })
  }
  const abort = vi.fn(async () => undefined)
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      const staged = await stageRuleSources(out, {
        changedPaths: ['src/a.ts'],
        diff: '',
        repo: { reader, refLabel: 'base' },
        related: [],
        missing: [],
      })
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return { headSha: 'd'.repeat(40), plan: PLAN, rules: ruleSummary(staged) }
    },
    abort,
    preview: async () => ({ verdict: 'Approve', reviews: [] }),
    plugins: async () => plugins,
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    rulePlugins,
    ...(models === undefined ? {} : { models }),
    exec,
    references: fixture('references'),
  } as unknown as ReviewSteps
  const outcome = await runReview(steps, {
    repo: 'acme/widgets',
    pr: 4,
    out,
    tree: '/tree',
    jobs: 1,
  })
  return { outcome, out, seen, abort, codexPrompt, codexCalls }
}

const pillarCalls = (seen: string[][]) =>
  seen.filter((args) => (args[1] as string).includes('rules prompt text'))
const systemOf = (args: string[]) => args[args.indexOf('--append-system-prompt') + 1]
const settingsOf = (args: string[]) => args[args.indexOf('--settings') + 1]

describe('runReview models', () => {
  it.each(['listing', 'AGENTS.md', '.no-mistakes/rules/check.yml'])(
    'skips Codex when staging fails for %s',
    async (failure) => {
      const plan = resolveModelPlan(undefined, {
        'pillar.rules': [
          { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true },
          { harness: 'claude', model: 'sonnet' },
        ],
      })
      const { out, codexCalls, seen } = await run(
        ['ratchet-workflows'],
        WITH_SKILLS,
        { plan },
        undefined,
        {
          label: 'base',
          list: async () => {
            if (failure === 'listing') throw new Error('listing failed')
            return ['REVIEW.md', failure]
          },
          read: async (path) => (path === failure ? undefined : 'Present rule'),
        },
      )
      expect(codexCalls).toBe(0)
      expect(pillarCalls(seen)).toHaveLength(1)
      expect(readFileSync(join(out, 'report.md'), 'utf8')).toContain(
        'rules: skipped codex gpt-x: refused (repository rules could not be staged)',
      )
    },
  )

  it('shows every inlined skill without an omission warning in a complete legacy report', async () => {
    const { out } = await run(['ratchet-workflows'], WITH_SKILLS)
    const file = join(out, 'report.json')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    saved.pillars[0].inlinedSkills = ['ratchet-workflows:documentation']
    writeFileSync(file, JSON.stringify(saved))
    const markdown = readFileSync(rerenderReport(out), 'utf8')
    expect(markdown).toContain('Skills inlined: ratchet-workflows:documentation')
    expect(markdown).not.toContain('Skills omitted:')
  })

  it('preserves the partial rules warning when regenerating a saved report', async () => {
    const { out } = await run(['ratchet-workflows'], WITH_SKILLS)
    const saved = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
    const ran = [
      { step: 'rules', harness: 'codex', model: 'gpt-x', waitedMs: 0, partialRules: true },
    ]
    saved.pillars[0].inlinedSkills = []
    writeFileSync(join(out, 'report.json'), JSON.stringify({ ...saved, ran }))
    const markdown = readFileSync(rerenderReport(out), 'utf8')
    expect(markdown).toContain(
      'Skills inlined: none\n\nSkills omitted: ratchet-workflows:documentation',
    )
    expect(markdown).toContain('| rules | codex | gpt-x | 0s | Partial rules delivery |')
  })

  // Staged skill sizes from no-mistakes #6773, plus 38,244 bytes of repository rules.
  const broad = [
    1862, 5847, 1288, 7718, 4427, 5728, 10788, 3391, 8323, 2624, 9641, 6797, 3690, 5493,
  ]
  it.each([
    { sizes: broad, readSkill: true },
    { sizes: [1_048_577], readSkill: 'excerpt' as const },
    { sizes: [...broad, 310_000], readSkill: false },
  ])('keeps rules on Codex with readSkill=$readSkill', async ({ sizes, readSkill }) => {
    const count = sizes.length
    const installPath = mkdtempSync(join(tmpdir(), 'rule-plugin-'))
    dirs.push(installPath)
    const skills = Array.from({ length: count + 1 }, (_, n) => {
      const dir = join(installPath, 'skills', `skill-${n}`)
      mkdirSync(dir, { recursive: true })
      const text = `---\nname: skill-${n}\ndescription: Check rule ${n}.\n---\n`.padEnd(
        sizes[n] ?? 500,
        String(n),
      )
      writeFileSync(join(dir, 'SKILL.md'), text)
      return { name: `ratchet-workflows:skill-${n}`, text }
    })
    const plan = resolveModelPlan(undefined, {
      'pillar.rules': [
        { harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true },
        { harness: 'claude', model: 'sonnet' },
      ],
    })
    const { out, codexPrompt, seen, codexCalls } = await run(
      ['ratchet-workflows'],
      {
        ...WITH_SKILLS,
        installs: [{ name: 'ratchet-workflows', installPath }],
      },
      { plan },
      skills.slice(0, count).map((skill) => skill.name),
      undefined,
      readSkill,
    )
    const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
    const row = report.ran.find((entry: { step: string }) => entry.step === 'rules')
    expect(row.harness).toBe('codex')
    expect(codexCalls).toBe(1)
    expect(pillarCalls(seen)).toHaveLength(0)
    expect(row.partialRules).toBe(readSkill ? undefined : true)
    const markdown = readFileSync(join(out, 'report.md'), 'utf8')
    expect(markdown.includes('Partial rules delivery')).toBe(!readSkill)
    expect(markdown).toContain(`Skills loaded: ${readSkill ? 'ratchet-workflows:skill-0' : 'none'}`)
    expect(codexPrompt).toContain(join(out, 'rules', 'INDEX.md'))
    expect(codexPrompt).toContain(join(out, 'rule-skills', 'INDEX.md'))
    expect(codexPrompt).toContain(join(out, 'rules', 'repo', 'src', 'AGENTS.md'))
    expect(codexPrompt).not.toContain('Keep exports typed.')
    expect(codexPrompt).not.toContain('policy: sample')
    for (const [index, skill] of skills.entries()) {
      const group = index < count ? [] : ['unselected']
      const path = join(
        out,
        'rule-skills',
        ...group,
        'ratchet-workflows',
        `skill-${index}`,
        'SKILL.md',
      )
      expect(codexPrompt?.includes(path)).toBe(index < count)
      expect(codexPrompt).not.toContain(JSON.stringify(skill.text))
      expect(readFileSync(path, 'utf8')).toBe(skill.text)
    }
  })

  it('records Codex command byte counts in both the pillar file and the report', async () => {
    const plan = resolveModelPlan(undefined, {
      'pillar.rules': [{ harness: 'codex', model: 'gpt-x', readsOutsideCheckout: true }],
    })
    const { out } = await run(['ratchet-workflows'], WITH_SKILLS, { plan })
    const context = join(out, 'review-context.md')
    const log = {
      commands: [`exit 0: cat ${context}`, 'exit 0: cat file1', 'exit 0: cat file2'],
      commandOutputBytes: [3, 0, 59],
      commandOutputCutMarker: [false, false, true],
    }
    expect(
      JSON.parse(readFileSync(join(out, 'reads.json'), 'utf8')).pillars[0].patchesRead,
    ).toEqual([context])
    expect(JSON.parse(readFileSync(join(out, 'pillars', 'rules.json'), 'utf8'))).toMatchObject(log)
    expect(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).pillars[0]).toMatchObject(log)
  })

  it('runs every step on the models config and lists them in the report', async () => {
    const plan = resolveModelPlan({
      steps: { select: 'large', pillars: 'small', verifier: 'small' },
    })
    const { outcome, out, seen } = await run(['ratchet-workflows'], WITH_SKILLS, { plan })
    expect(outcome.ok).toBe(true)
    const modelOf = (args: string[]) => args[args.indexOf('--model') + 1]
    expect(seen.map(modelOf)).toEqual(['opus', 'haiku', 'haiku'])
    const report = readFileSync(join(out, 'report.md'), 'utf8')
    expect(report).toContain('### Models')
    expect(report).toContain('| selection | claude | opus |')
  })
})

describe('runReview rule plugins', () => {
  it('gives a default run the pillar contract as it is on disk, and the default plugins on', async () => {
    const { outcome, seen } = await run(DEFAULT_RULE_PLUGINS, {
      enabled: [
        { id: 'ratchet-workflows@m', version: '1' },
        ...DEFAULT_RULE_PLUGINS.filter((name) => name !== 'ratchet-workflows').map((name) => ({
          id: `${name}@m`,
          version: '1',
        })),
      ],
      installs: [
        SKILLS,
        { name: 'no-mistakes-rules', installPath: fixture('plugins/no-mistakes-rules') },
        ...['ratchet-github', 'ratchet-backend', 'ratchet-code'].map((name) => ({
          name,
          installPath: fixture('plugins/skills'),
        })),
      ],
    })
    expect(outcome.ok).toBe(true)
    const [pillar] = pillarCalls(seen) as string[][]
    expect(systemOf(pillar as string[])).toContain(
      '_contract prompt text\n\n- Shared rule skills: from the `no-mistakes-rules`, `ratchet-workflows`, `ratchet-github`, `ratchet-backend` and `ratchet-code` plugins.\n- Other input.',
    )
    expect(settingsOf(pillar as string[])).toBe(
      JSON.stringify({
        enabledPlugins: Object.fromEntries(
          [
            'ratchet-workflows',
            ...DEFAULT_RULE_PLUGINS.filter((n) => n !== 'ratchet-workflows'),
          ].map((name) => [`${name}@m`, true]),
        ),
        advisorModel: '',
      }),
    )
  })

  it('renders the configured plugins into the pillar prompt and turns the others off', async () => {
    const { outcome, seen } = await run(['ratchet-workflows'], WITH_SKILLS)
    expect(outcome.ok).toBe(true)
    const [pillar] = pillarCalls(seen) as string[][]
    expect(systemOf(pillar as string[])).toContain(
      '- Shared rule skills: from the `ratchet-workflows` plugin.',
    )
    expect(systemOf(pillar as string[])).toContain(
      'A pillar file may name a skill from a plugin this run does not load',
    )
    expect(settingsOf(pillar as string[])).toBe(
      JSON.stringify({
        enabledPlugins: { 'ratchet-workflows@m': true, 'no-mistakes-rules@m': false },
        advisorModel: '',
      }),
    )
  })

  it('selects no skills and calls no selection model when the list is empty', async () => {
    const { outcome, out, seen } = await run([], { ...WITH_SKILLS, installs: [] })
    expect(outcome.ok).toBe(true)
    expect(JSON.parse(readFileSync(join(out, 'skills.json'), 'utf8'))).toEqual({
      selected: [],
      available: 0,
      usage: null,
    })
    expect(seen.some((args) => args[args.indexOf('--tools') + 1] === '')).toBe(false)
    const pillars = pillarCalls(seen)
    expect(pillars).toHaveLength(1)
    const [pillar] = pillars as string[][]
    expect(settingsOf(pillar as string[])).toBe(
      JSON.stringify({
        enabledPlugins: { 'ratchet-workflows@m': false, 'no-mistakes-rules@m': false },
        advisorModel: '',
      }),
    )
    expect(systemOf(pillar as string[])).toContain('no shared rule plugins are configured')
    expect(pillar?.[1]).not.toContain('no-mistakes-rules')
    expect(pillar?.[1]).not.toContain('Skill tool once')
  })

  it('fails before any model call naming a configured plugin not enabled at user scope', async () => {
    const { outcome, seen, abort } = await run(DEFAULT_RULE_PLUGINS, WITH_SKILLS)
    expect(outcome.ok).toBe(false)
    expect(outcome.summary.error).toBe(
      'rule plugins missing or not enabled at user scope: no-mistakes-rules, ratchet-github, ratchet-backend, ratchet-code',
    )
    expect(seen).toEqual([])
    expect(abort).toHaveBeenCalledTimes(1)
  })

  it('fails before any model call naming each configured plugin that holds no skills', async () => {
    const plugins = {
      enabled: [],
      installs: [SKILLS, { name: 'other', installPath: fixture('plugins/missing') }],
    }
    const { outcome, seen } = await run(['ratchet-workflows', 'other'], plugins)
    expect(outcome.ok).toBe(false)
    expect(outcome.summary.error).toBe('rule plugins with no skills: other')
    expect(seen).toEqual([])
  })
})
