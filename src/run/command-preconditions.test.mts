import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../cli/command-review.mts', () => ({ reviewCommand: vi.fn() }))

import { reviewCommand } from '../cli/command-review.mts'
import { NO_CONFIGS, parseRepoConfig } from '../review/rules/config.mts'
import type { RunValues } from './command.mts'
import { type FakeOptions } from './fake-deps.mts'
import { PULL, runWith, setup as makeFake, type Fake, type Review } from './harness.mts'
import type { RunLine } from './output.mts'

let root: string
let stdout: string[]

const setup = (options: Partial<FakeOptions> = {}, review: Review = {}) =>
  makeFake(root, options, review)

async function run(fake: Fake, values: RunValues = PULL): Promise<{ code: number; line: RunLine }> {
  const { code, lines } = await runWith(fake, stdout, values)
  expect(lines).toHaveLength(1)
  return { code, line: lines[0] as RunLine }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'run-command-'))
  mkdirSync(join(root, 'tmp'))
  stdout = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout.push(String(chunk))
    return true
  })
  vi.mocked(reviewCommand).mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(root, { recursive: true, force: true })
})

describe('runCommand preconditions', () => {
  const refused = async (options: Partial<FakeOptions>, values: RunValues = PULL) => {
    const fake = setup(options)
    const result = await run(fake, values)
    expect(result.code).toBe(12)
    expect(result.line.outcome).toBe('error')
    expect(fake.io.headSha).not.toHaveBeenCalled()
    expect(vi.mocked(reviewCommand)).not.toHaveBeenCalled()
    return result.line
  }

  it('rejects a forced rerun with no credential-safe evidence candidate before reading the head', async () => {
    const evidence = [
      {
        name: 'logs',
        description: 'Logs',
        guide: { file: '/g' },
        commands: ['aws logs'],
        env: { KEY: 'private' },
      },
    ]
    const line = await refused(
      { ownerConfig: { evidence } },
      { ...PULL, force: true, model: ['evidence=codex:x+outside'] },
    )
    expect(line.reason).toContain('--model evidence: evidence with env')
  })

  it('needs both default rule plugins', async () => {
    expect((await refused({ plugins: ['ratchet-workflows'] })).reason).toBe(
      'rule plugins missing or not enabled at user scope: no-mistakes-rules, ratchet-github, ratchet-backend, ratchet-code',
    )
  })

  it('needs the configured rule plugins instead of the defaults', async () => {
    const ownerConfig = { rulePlugins: ['team-rules'] }
    expect((await refused({ ownerConfig })).reason).toBe(
      'rule plugins missing or not enabled at user scope: team-rules',
    )
  })

  it('reviews when the configured rule plugins are enabled', async () => {
    const fake = setup({ ownerConfig: { rulePlugins: ['team-rules'] }, plugins: ['team-rules'] })
    await run(fake)
    expect(vi.mocked(reviewCommand)).toHaveBeenCalled()
  })

  it('runs with a removed setting in the config, and lists it in problems only', async () => {
    const stale = { run: { rules: { 'unclear-intent': false }, hold: ['not-app-identity'] } }
    const { code, line } = await run(setup({ ownerConfig: stale }))
    expect(code).toBe(0)
    expect(line.problems).toEqual([
      'acme.json run rules: removed setting, ignored; delete it',
      'acme.json run hold.not-app-identity: removed setting, ignored; delete it',
    ])
    expect(line.attention).toEqual([])
  })

  it('reports retired pillar settings from both config sources without flagging the review', async () => {
    const ownerConfig = {
      pillars: { disabled: ['security'] },
      models: { steps: { 'pillar.security': 'obsolete' } },
    }
    const fake = setup({ ownerConfig })
    const own = {
      pillars: {
        enabled: ['security'],
        disabled: ['security', 'history'],
        extra: [{ name: 'security', prompt: 'Old' }],
      },
      models: ownerConfig.models,
      plan: { securityPaths: ['infra/**'] },
    }
    const config = parseRepoConfig(JSON.stringify(own), 'own.json', 'target')
    expect(config.problems).toEqual([])
    expect(config.pillars).toEqual({ disabled: ['history'] })
    vi.mocked(fake.deps.targetConfig).mockResolvedValue({ config, problems: config.problems })
    const { code, line } = await run(fake)
    expect(code).toBe(0)
    expect(line.problems).toEqual(
      [
        'acme.json pillars.disabled: security',
        'acme.json models.steps["pillar.security"]',
        'own.json pillars.disabled: security',
        'own.json pillars.enabled: security',
        'own.json pillars.extra: security',
        'own.json models.steps["pillar.security"]',
        'own.json plan.securityPaths',
      ].map((key) => `${key}: removed setting, ignored; delete it`),
    )
    expect(line.attention).toEqual([])
  })

  it('needs no plugin when the configured list is empty', async () => {
    const fake = setup({ ownerConfig: { rulePlugins: [] }, plugins: [] })
    await run(fake)
    expect(vi.mocked(reviewCommand)).toHaveBeenCalled()
  })

  it('refuses a rule plugin that is enabled but not at user scope', async () => {
    const fake = setup()
    const both = (await fake.deps.pluginInfo()).enabled
    vi.mocked(fake.deps.pluginInfo).mockResolvedValue({
      enabled: both,
      installs: [{ name: 'ratchet-workflows', installPath: '/p' }],
    })
    expect((await run(fake)).line.reason).toBe(
      'rule plugins missing or not enabled at user scope: no-mistakes-rules, ratchet-github, ratchet-backend, ratchet-code',
    )
  })

  it('refuses a rulePlugins entry with a marketplace suffix, naming the file', async () => {
    const line = await refused({ ownerConfig: { rulePlugins: ['a@market'] } })
    expect(line.reason).toContain('settings invalid: acme.json rulePlugins: ')
  })

  it('refuses a machine config with a problem, naming it', async () => {
    const line = await refused({ ownerConfig: { run: { hold: ['nope'] } } })
    expect(line.reason).toContain('settings invalid: acme.json run hold: unknown rule "nope"')
  })

  it('refuses a problem in the repository machine file', async () => {
    const fake = setup()
    const own = parseRepoConfig('{"run":{"nope":1}}', 'Acme/Widgets.json')
    vi.mocked(fake.deps.configs).mockReturnValue({ ...NO_CONFIGS, problems: own.problems })
    expect((await run(fake)).line.reason).toContain('settings invalid: Acme/Widgets.json')
  })

  it('reviews widgets despite a config problem in widgets.tools', async () => {
    const fake = setup()
    const other = parseRepoConfig('{"run":{"riskyPaths":[]}}', 'acme/widgets.tools.json')
    expect(other.problems).toEqual([
      'acme/widgets.tools.json run: unknown key "riskyPaths" ignored',
    ])
    vi.mocked(fake.deps.configs).mockReturnValue({ ...NO_CONFIGS, problems: other.problems })
    await run(fake)
    expect(reviewCommand).toHaveBeenCalled()
  })

  it('refuses a config kept in two formats, naming both files', async () => {
    const fake = setup()
    const both = 'acme.json and acme.jsonc: more than one file for the same config; none is used'
    vi.mocked(fake.deps.configs).mockReturnValue({ ...NO_CONFIGS, problems: [both] })
    expect((await run(fake)).line.reason).toContain(`settings invalid: ${both}`)
  })

  it('refuses a problem in the reviewed repository own file', async () => {
    const fake = setup()
    vi.mocked(fake.deps.targetConfig).mockResolvedValue({ config: undefined, problems: ['bad'] })
    expect((await run(fake)).code).toBe(12)
  })

  it('refuses when the App identity cannot be looked up', async () => {
    expect((await refused({ loginError: 'own identity lookup failed' })).reason).toBe(
      'own identity lookup failed',
    )
  })

  it.each([new Error('claude is not installed'), 'plain'])(
    'refuses when plugins cannot be listed (%s)',
    async (thrown) => {
      const fake = setup()
      vi.mocked(fake.deps.pluginInfo).mockRejectedValue(thrown)
      expect((await run(fake)).line.reason).toBe(
        String(thrown instanceof Error ? thrown.message : thrown),
      )
    },
  )

  it.each([
    [{ pr: '4' }, '--repo and --pr are required.'],
    [{ repo: ['acme/widgets'] }, '--repo and --pr are required.'],
    [{ repo: ['nope'], pr: '4' }, undefined],
    [{ ...PULL, post: 'later' }, '--post must be auto or hold.'],
    [{ ...PULL, effort: 'extreme' }, '--effort must be one of low, medium, high.'],
    [{ ...PULL, model: ['verifier'] }, '--model verifier: expected step=harness:model.'],
  ] as Array<[RunValues, string | undefined]>)('refuses the flags %j', async (values, reason) => {
    const line = await refused({}, values)
    if (reason !== undefined) expect(line.reason).toBe(reason)
    expect(line.exitCode).toBe(12)
  })
})
