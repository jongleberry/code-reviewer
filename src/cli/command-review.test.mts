import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./command-loop.mts', () => ({
  claimCommand: vi.fn(async () => ({ claimed: true })),
  abortCommand: vi.fn(async () => ({ aborted: true })),
  skipCommand: vi.fn(async () => ({ skipped: true })),
  prepareCommand: vi.fn(async () => ({ headSha: 'sha' })),
}))
vi.mock('../review/post.mts', () => ({
  postFinalReview: vi.fn(async () => ({ verdict: 'Comment', reviews: [] })),
}))
vi.mock('../review/run/review.mts', () => ({
  runReview: vi.fn(async () => ({ ok: true, summary: { claimed: true } })),
}))

import { postFinalReview } from '../review/post.mts'
import { runReview, type ReviewSteps } from '../review/run/review.mts'
import { abortCommand, claimCommand, prepareCommand, skipCommand } from './command-loop.mts'
import { reportCommand, reviewCommand } from './command-review.mts'
import { resolveAnalysis } from '../review/analysis-settings.mts'
import { NO_CONFIGS, parseRepoConfig } from '../review/rules/config.mts'
import type { TargetConfig } from '../review/rules/target-config.mts'
import type { ReviewDeps } from './deps.mts'
import { DEFAULT_RULE_PLUGINS } from '../review/plugins.mts'

afterEach(() => {
  vi.clearAllMocks()
  configs.mockImplementation(() => NO_CONFIGS)
})

const TARGET = { repo: 'acme/widgets', pr: 4 }
const guide = vi.fn(async () => 'guide text')
const configs = vi.fn(() => NO_CONFIGS)
const targetConfig = vi.fn(async (_repo: string): Promise<TargetConfig> => ({
  config: undefined,
  problems: [],
}))
const guideReader = vi.fn(() => guide)
const learnings = vi.fn<ReviewDeps['learnings']>()
const deps = {
  configs,
  targetConfig,
  learnings,
  guideReader,
  createIo: vi.fn(() => ({})),
  pluginInfo: vi.fn(async () => ({ enabled: [], installs: [] })),
  exec: vi.fn(async () => ''),
  references: vi.fn(() => '/refs'),
  tracker: vi.fn(() => ({
    dir: '/state',
    read: () => undefined,
    append: () => undefined,
    now: () => new Date('2026-05-06T07:08:09.000Z'),
  })),
} as unknown as ReviewDeps

async function steps(values: Parameters<typeof reviewCommand>[0] = { out: 'o', tree: 't' }) {
  await reviewCommand(values, TARGET, deps)
  const [wired, options] = vi.mocked(runReview).mock.calls[0] as unknown as [
    ReviewSteps,
    { jobs: number; out: string; tree: string },
  ]
  return { wired, options }
}

describe('reviewCommand', () => {
  it('needs --out and --tree', async () => {
    const needs = 'review needs --out and --tree.'
    await expect(reviewCommand({ out: 'o' }, TARGET, deps)).rejects.toThrow(needs)
    await expect(reviewCommand({ tree: 't' }, TARGET, deps)).rejects.toThrow(needs)
  })

  it('resolves --out and --tree to absolute paths and defaults to three jobs', async () => {
    const { options } = await steps()
    expect(options).toMatchObject({
      repo: 'acme/widgets',
      pr: 4,
      out: resolve('o'),
      tree: resolve('t'),
      jobs: 3,
    })
  })
  it('takes the pillar jobs and the timeouts from the machine limits, and --jobs over them', async () => {
    const limits = {
      pillarJobs: 7,
      runTimeoutSeconds: 600,
      stallTimeoutSeconds: 120,
      codexFullStallTimeoutSeconds: 420,
      codexCommandIdleSeconds: 90,
      selectTimeoutSeconds: 30,
      contextDeadlineSeconds: 20,
    }
    configs.mockImplementation(() => ({
      ...NO_CONFIGS,
      byRepo: new Map([
        ['acme/widgets', parseRepoConfig(JSON.stringify({ limits }), 'acme/widgets.json', 'repo')],
      ]),
    }))
    const wired = await steps({ out: 'o', tree: 't' })
    expect(wired.options.jobs).toBe(7)
    expect(wired.wired.models?.limits).toEqual({
      runTimeoutMs: 600_000,
      stallTimeoutMs: 120_000,
      codexFullStallTimeoutMs: 420_000,
      codexCommandIdleMs: 90_000,
      selectTimeoutMs: 30_000,
      contextDeadlineMs: 20_000,
    })
    vi.clearAllMocks()
    expect((await steps({ out: 'o', tree: 't', jobs: '2' })).options.jobs).toBe(2)
  })

  it('passes the points of a --focus file, or of a run, to the review', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-focus-'))
    const file = join(dir, 'focus.txt')
    writeFileSync(file, '- a\n- b\n')
    await steps({ out: 'o', tree: 't', focus: file })
    expect(vi.mocked(runReview).mock.calls[0]?.[1]).toMatchObject({ focus: ['a', 'b'] })
    vi.clearAllMocks()
    await steps({ out: 'o', tree: 't', focusPoints: ['c'] })
    expect(vi.mocked(runReview).mock.calls[0]?.[1]).toMatchObject({ focus: ['c'] })
    vi.clearAllMocks()
    await steps({ out: 'o', tree: 't' })
    expect(vi.mocked(runReview).mock.calls[0]?.[1]).not.toHaveProperty('focus')
    await expect(
      reviewCommand({ out: 'o', tree: 't', focus: join(dir, 'missing.txt') }, TARGET, deps),
    ).rejects.toThrow('--focus')
    rmSync(dir, { recursive: true, force: true })
  })

  it('validates --jobs', async () => {
    expect((await steps({ out: 'o', tree: 't', jobs: '5' })).options.jobs).toBe(5)
    for (const jobs of ['0', 'x', '1.5']) {
      await expect(reviewCommand({ out: 'o', tree: 't', jobs }, TARGET, deps)).rejects.toThrow(
        '--jobs must be a positive integer.',
      )
    }
  })

  it('wires each step to the shared command functions with resolved paths', async () => {
    const { wired } = await steps({ out: 'o', tree: 't', clones: 'c', force: true })
    await wired.claim()
    const targetOf = vi.mocked(claimCommand).mock.calls[0]?.[1] as () => unknown
    expect(targetOf()).toBe(TARGET)
    await wired.prepare()
    await wired.skip('why', 'f'.repeat(40))
    await wired.abort()
    expect(vi.mocked(skipCommand).mock.calls[0]?.[0]).toMatchObject({ reason: 'why' })
    expect(vi.mocked(skipCommand).mock.calls[0]?.[3]).toBe('f'.repeat(40))
    expect(vi.mocked(claimCommand).mock.calls[0]?.[0]).toMatchObject({
      out: resolve('o'),
      force: true,
    })
    expect(vi.mocked(prepareCommand).mock.calls[0]?.[0]).toMatchObject({
      out: resolve('o'),
      tree: resolve('t'),
      clones: resolve('c'),
    })
    expect(vi.mocked(skipCommand).mock.calls[0]?.[0]).toMatchObject({ reason: 'why' })
    expect(vi.mocked(abortCommand).mock.calls[0]?.[0]).toMatchObject({ requeue: false })
    expect(await wired.plugins()).toEqual({ enabled: [], installs: [] })
    expect(wired.exec).toBe(deps.exec)
    expect(wired.references).toBe('/refs')
  })

  const source = {
    name: 'aws',
    description: 'Logs.',
    guide: { file: '/g.md' },
    commands: ['aws logs get-query-results'],
    env: {},
  }
  it('wires the evidence step to the machine config and the clone root', async () => {
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([['acme/widgets', { consumes: [], evidence: [source], problems: [] }]]),
    })
    const { wired } = await steps({ out: 'o', tree: 't', clones: 'c' })
    const setup = await wired.evidence()
    expect(setup.sources).toEqual([source])
    expect(guideReader).toHaveBeenCalledWith(resolve('c'))
    expect(setup.readGuide).toBe(guide)
    configs.mockReturnValue(NO_CONFIGS)
    expect((await wired.evidence()).sources).toEqual([source])
  })

  it('requires a prefix-enforcing candidate before claiming credentialed evidence', async () => {
    const evidence = [{ ...source, env: { KEY: 'private' } }]
    const config = { consumes: [], problems: [], evidence }
    configs.mockReturnValue({ ...NO_CONFIGS, byRepo: new Map([['acme/widgets', config]]) })
    const values = { out: 'o', tree: 't', model: ['evidence=codex:x+outside'] }
    await expect(steps(values)).rejects.toThrow(/--model evidence: .*env.*shell prefixes/)
    expect(runReview).not.toHaveBeenCalled()
    await steps({ ...values, model: [...values.model, 'evidence=claude:opus'] })
  })

  it('wires the analysis tools from the machine config and the clone root', async () => {
    const tool = {
      name: 'graph',
      description: 'Code graph.',
      guide: { text: 'Use it.' },
      commands: ['graph dependents'],
    }
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([['acme/widgets', { consumes: [], analysis: [tool], problems: [] }]]),
    })
    const { wired } = await steps({ out: 'o', tree: 't', clones: 'c' })
    const setup = await (wired.analysis as NonNullable<typeof wired.analysis>)()
    expect(setup.tools).toEqual([tool])
    expect(guideReader).toHaveBeenCalledWith(resolve('c'))
    expect(setup.readGuide).toBe(guide)
  })

  it('wires the web references from the machine config only', async () => {
    const reference = { name: 'aws', description: 'Docs.', domains: ['docs.aws.amazon.com'] }
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([['acme/widgets', { consumes: [], references: [reference], problems: [] }]]),
    })
    expect((await steps()).wired.webReferences).toEqual([reference])
  })

  it('hands the review the learnings client deps builds for the repository, and none without one', async () => {
    expect((await steps()).wired).not.toHaveProperty('learnings')
    vi.clearAllMocks()
    const client = { search: vi.fn(), get: vi.fn(), write: vi.fn() }
    learnings.mockReturnValueOnce(client)
    expect((await steps()).wired.learnings).toBe(client)
    expect(learnings).toHaveBeenCalledWith('acme/widgets')
  })

  it('hands the review the pillars the config sets, and refuses before claiming when it leaves none', async () => {
    const set = (pillars: unknown) =>
      configs.mockReturnValue({
        ...NO_CONFIGS,
        byRepo: new Map([
          ['acme/widgets', parseRepoConfig(JSON.stringify({ pillars }), 'acme/widgets.json')],
        ]),
      })
    expect((await steps()).wired.pillars).toEqual({ disabled: [], extra: [] })
    vi.clearAllMocks()
    set({ disabled: ['design'] })
    expect((await steps()).wired.pillars).toEqual({ disabled: ['design'], extra: [] })
    vi.clearAllMocks()
    set({ disabled: ['rules', 'correctness', 'design', 'blast-radius', 'history'] })
    await expect(reviewCommand({ out: 'o', tree: 't' }, TARGET, deps)).rejects.toThrow(
      'every built-in pillar is disabled',
    )
    expect(runReview).not.toHaveBeenCalled()
    expect(claimCommand).not.toHaveBeenCalled()
  })

  it('takes evidence, references and rule plugins from a repository file only when trusted', async () => {
    const own = {
      consumes: [],
      evidence: [
        { name: 'own', description: 'Logs.', guide: { file: '/g.md' }, commands: ['ls'], env: {} },
      ],
      references: [{ name: 'own', description: 'Docs.', domains: ['own.example.com'] }],
      rulePlugins: ['own-rules'],
      problems: [],
    }
    targetConfig.mockResolvedValue({ config: own, problems: [] })
    const untrusted = await steps()
    expect(targetConfig).toHaveBeenCalledWith('acme/widgets')
    expect(untrusted.wired.webReferences).toEqual([])
    expect(untrusted.wired.rulePlugins).toEqual(DEFAULT_RULE_PLUGINS)
    vi.clearAllMocks()
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([['acme/widgets', { consumes: [], trustRepoConfig: true, problems: [] }]]),
    })
    try {
      const { wired } = await steps()
      expect(wired.webReferences).toEqual(own.references)
      expect(wired.rulePlugins).toEqual(['own-rules'])
      expect((await wired.evidence()).sources).toEqual(own.evidence)
    } finally {
      configs.mockReturnValue(NO_CONFIGS)
      targetConfig.mockResolvedValue({ config: undefined, problems: [] })
    }
  })

  it('grants no analysis from a trusted repository file', async () => {
    const tool = {
      name: 'own',
      description: 'Graph.',
      guide: { text: 'Use it.' },
      commands: ['graph dependents'],
    }
    const own = parseRepoConfig(
      JSON.stringify({ analysis: [tool] }),
      'acme/widgets/.code-reviewer.json',
      'trusted',
    )
    expect(own.analysis).toBeUndefined()
    targetConfig.mockResolvedValue({ config: own, problems: [] })
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([['acme/widgets', { consumes: [], trustRepoConfig: true, problems: [] }]]),
    })
    try {
      const { wired } = await steps()
      const setup = await (wired.analysis as NonNullable<typeof wired.analysis>)()
      expect(setup.tools).toEqual([])
      expect(resolveAnalysis(configs(), 'acme/widgets').tools).toEqual([])
    } finally {
      configs.mockReturnValue(NO_CONFIGS)
      targetConfig.mockResolvedValue({ config: undefined, problems: [] })
    }
  })

  it('has no web references without a machine list', async () => {
    expect((await steps()).wired.webReferences).toEqual([])
  })

  it('uses the default rule plugins unless a machine config lists others, even none', async () => {
    expect((await steps()).wired.rulePlugins).toEqual(DEFAULT_RULE_PLUGINS)
    vi.clearAllMocks()
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([['acme/widgets', { consumes: [], rulePlugins: [], problems: [] }]]),
    })
    expect((await steps()).wired.rulePlugins).toEqual([])
  })

  it('gives the models a watch that writes progress to deps unless --quiet', async () => {
    const progress = vi.fn()
    const loud = { ...deps, progress } as unknown as ReviewDeps
    await reviewCommand({ out: 'o', tree: 't' }, TARGET, loud)
    const [first] = vi.mocked(runReview).mock.calls[0] as unknown as [ReviewSteps]
    first.models?.watch?.write?.('hello\n')
    expect(progress).toHaveBeenCalledWith('hello\n')
    vi.clearAllMocks()
    await reviewCommand({ out: 'o', tree: 't', quiet: true }, TARGET, loud)
    const [second] = vi.mocked(runReview).mock.calls[0] as unknown as [ReviewSteps]
    expect(second.models?.watch?.write).toBeUndefined()
  })

  it('sets the cost ceiling from --max-cost, and rejects a bad one before anything runs', async () => {
    const { wired } = await steps({ out: 'o', tree: 't', 'max-cost': '3' })
    expect(wired.models?.watch?.ceilingUsd).toBe(3)
    vi.clearAllMocks()
    await expect(
      reviewCommand({ out: 'o', tree: 't', 'max-cost': '-1' }, TARGET, deps),
    ).rejects.toThrow('--max-cost')
    expect(runReview).not.toHaveBeenCalled()
  })

  it('records the harness failures of a review that threw, and rejects with that error', async () => {
    const files = new Map<string, string>([
      [resolve('o', 'context.json'), JSON.stringify({ headSha: 'abc' })],
      [
        resolve('o', 'failed-steps.json'),
        JSON.stringify([{ step: 'verify', harness: 'claude', failure: 'rate_limited' }]),
      ],
    ])
    const appended: Array<[string, string]> = []
    const local = {
      ...deps,
      tracker: vi.fn(() => ({
        dir: '/state',
        read: (path: string) => files.get(path),
        append: (path: string, text: string) => void appended.push([path, text]),
        now: () => new Date('2026-05-06T07:08:09.000Z'),
      })),
    } as unknown as ReviewDeps
    const failure = new Error('verifier failed')
    vi.mocked(runReview).mockRejectedValueOnce(failure)
    await expect(reviewCommand({ out: 'o', tree: 't' }, TARGET, local)).rejects.toBe(failure)
    expect(appended).toHaveLength(1)
    expect(appended[0]?.[0]).toBe('/state/harness-failures.jsonl')
    expect(JSON.parse(appended[0]?.[1] ?? '')).toMatchObject({
      step: 'verify',
      harness: 'claude',
      kind: 'rate_limited',
      run: 'acme/widgets#4@abc',
    })
  })

  it('keeps the review error when recording the failures itself fails, and records nothing without a head', async () => {
    const append = vi.fn(() => {
      throw new Error('disk full')
    })
    const files = new Map([
      [resolve('o', 'context.json'), JSON.stringify({ headSha: 'abc' })],
      [
        resolve('o', 'failed-steps.json'),
        JSON.stringify([{ step: 'verify', harness: 'claude', failure: 'rate_limited' }]),
      ],
    ])
    const local = {
      ...deps,
      tracker: vi.fn(() => ({
        dir: '/state',
        read: (path: string) => files.get(path),
        append,
        now: () => new Date(),
      })),
    } as unknown as ReviewDeps
    const failure = new Error('selection failed')
    vi.mocked(runReview).mockRejectedValueOnce(failure)
    await expect(reviewCommand({ out: 'o', tree: 't' }, TARGET, local)).rejects.toBe(failure)
    expect(append).toHaveBeenCalledOnce()
    files.delete(resolve('o', 'context.json'))
    append.mockClear()
    vi.mocked(runReview).mockRejectedValueOnce(failure)
    await expect(reviewCommand({ out: 'o', tree: 't' }, TARGET, local)).rejects.toBe(failure)
    expect(append).not.toHaveBeenCalled()
  })

  it('stops on a bad limits value instead of dropping the ceiling', async () => {
    configs.mockReturnValue({
      ...NO_CONFIGS,
      byRepo: new Map([
        [
          'acme/widgets',
          parseRepoConfig(JSON.stringify({ limits: { maxCostUsd: -1 } }), 'acme/widgets.json'),
        ],
      ]),
      problems: [
        'acme/widgets.json limits.maxCostUsd: must be a number greater than 0; limits ignored',
      ],
    })
    await expect(reviewCommand({ out: 'o', tree: 't' }, TARGET, deps)).rejects.toThrow(
      'limits.maxCostUsd',
    )
    expect(runReview).not.toHaveBeenCalled()
  })

  it.each([
    [
      'a problem in any machine key',
      'acme/widgets.json labels.requested: must be a string; ignored',
      [],
    ],
    ['a problem in the repository file', undefined, ['acme/widgets/.code-reviewer.json: bad key']],
  ])('stops before any claim or model step on %s', async (_name, machine, own) => {
    configs.mockReturnValue({ ...NO_CONFIGS, problems: machine === undefined ? [] : [machine] })
    targetConfig.mockResolvedValueOnce({ config: undefined, problems: own })
    await expect(reviewCommand({ out: 'o', tree: 't' }, TARGET, deps)).rejects.toThrow(
      /^settings invalid: .*(labels\.requested|code-reviewer\.json)/u,
    )
    for (const call of [runReview, claimCommand, prepareCommand])
      expect(call).not.toHaveBeenCalled()
    expect(deps.exec).not.toHaveBeenCalled()
  })

  it('previews with a dry run', async () => {
    const { wired } = await steps()
    const input = { effort: 'high', summary: '', skipped: [], findings: [] } as never
    await wired.preview(input, 'sha')
    expect(postFinalReview).toHaveBeenCalledWith(expect.anything(), input, 'sha', { dryRun: true })
  })
})

describe('reportCommand', () => {
  it('needs --out', () => {
    expect(() => reportCommand({})).toThrow('report needs --out.')
  })

  it('renders report.md again from report.json', () => {
    const out = mkdtempSync(join(tmpdir(), 'report-cmd-'))
    try {
      writeFileSync(
        join(out, 'report.json'),
        JSON.stringify({
          version: 1,
          repo: 'a/b',
          pr: 1,
          title: 'T',
          url: 'u',
          headSha: 'abcdef0123',
          mode: 'skip',
          effort: 'low',
          reasons: [],
          skipReason: 'Nope.',
          verdict: null,
          skipped: [],
          skillSelection: { selected: [], available: 0, usage: null },
          pillars: [],
          verifier: null,
          findings: [],
          summary: '',
          pullRequestSummary: '',
        }),
      )
      const { report } = reportCommand({ out })
      expect(report).toBe(join(out, 'report.md'))
      expect(readFileSync(report, 'utf8')).toContain('**Skipped:** Nope.')
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
