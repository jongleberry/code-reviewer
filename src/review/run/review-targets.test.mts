import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { focusSection } from '../focus.mts'
import type { ReviewPlan } from '../plan.mts'
import { renderHeader } from '../render.mts'
import type { TargetSettings } from '../targets-settings.mts'
import { checkFile, installOf } from './plugin-install-fake-io.mts'
import { combineFocusPoints, pickTargets } from './review-focus.mts'
import { runReview, type ReviewSteps } from './review.mts'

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
  pillars: [{ pillar: 'correctness', model: 'sonnet' }],
  verifierModel: 'opus',
  skipped: [],
  reasons: [],
}
const TARGET_WHEN =
  'The change adds a lock, compare-and-set, retry on conflict, or other guard against two runs of the same code overlapping.'
const TARGET_POINT =
  'The change adds a guard against two runs of the same code overlapping. Find every caller of the guarded code and how each is scheduled or enqueued, then look for what already serialises them: a queue ordering or group key with concurrency 1, a fixed job id or dedupe key, a single schedule, a unique constraint, an existing lock. Claim to test: two runs can overlap, so the guard is needed.'

const result = (structured: unknown) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.1,
    num_turns: 1,
    structured_output: structured,
  })

function referencesWithTarget(): string {
  const dir = mkdtempSync(join(tmpdir(), 'refs-targets-'))
  dirs.push(dir)
  cpSync(fixture('references'), dir, { recursive: true })
  mkdirSync(join(dir, 'targets'), { recursive: true })
  writeFileSync(
    join(dir, 'targets', 'unneeded-concurrency-guard.md'),
    `---\nname: unneeded-concurrency-guard\nwhen: ${TARGET_WHEN}\n---\n\n${TARGET_POINT}\n`,
  )
  return dir
}

type Call = { prompt: string; schema: string; tools: string }
type Scenario = {
  selectedTargets?: unknown
  failSelection?: boolean
  focusStatus?: 'holds' | 'does_not_hold' | 'not_checked'
  requesterPoints?: string[]
  targetSettings?: TargetSettings
  rulePlugins?: string[]
  plan?: ReviewPlan
  installs?: Array<{ name: string; installPath: string }>
}

const isFocusCall = (call: Call) => call.prompt.includes('Check every point against the code')

async function runScenario(scenario: Scenario) {
  const out = mkdtempSync(join(tmpdir(), 'review-targets-'))
  dirs.push(out)
  const references = referencesWithTarget()
  const calls: Call[] = []
  const skipped: string[] = []
  const exec: Exec = async (_command, args) => {
    const prompt = args[1] as string
    const schema = args[args.indexOf('--json-schema') + 1] as string
    const tools = args[args.indexOf('--tools') + 1] as string
    calls.push({ prompt, schema, tools })
    if (tools === '') {
      if (scenario.failSelection) return 'not json'
      return result({
        skills: [],
        ...(scenario.selectedTargets === undefined ? {} : { targets: scenario.selectedTargets }),
      })
    }
    if (prompt.includes('Check every point against the code')) {
      const status = scenario.focusStatus ?? 'holds'
      const reqCount = scenario.requesterPoints?.length ?? 0
      const points = [
        ...Array.from({ length: reqCount }, (_, index) => ({
          index,
          status: 'holds',
          basis: 'Requester point holds.',
          path: 'a.ts',
          line: 1,
        })),
        {
          index: reqCount,
          status,
          basis:
            status === 'does_not_hold'
              ? 'Ordering key with concurrency 1 serialises runs.'
              : 'Runs can overlap.',
          ...(status === 'not_checked' ? {} : { path: 'a.ts', line: 5 }),
        },
      ]
      return result({
        points,
        findings:
          status === 'does_not_hold'
            ? [
                {
                  severity: 'medium',
                  title: 'Unneeded compare-and-set guard',
                  body: 'Queue already runs at concurrency 1.',
                  path: 'a.ts',
                  line: 5,
                },
              ]
            : [],
      })
    }
    if (prompt.includes('VERIFIER prompt text')) {
      return result({
        summary: 'S.',
        pullRequestSummary: 'P.',
        findings: prompt.includes('Unneeded compare-and-set guard')
          ? [
              {
                pillar: 'focus',
                severity: 'medium',
                title: 'Unneeded compare-and-set guard',
                body: 'Queue already runs at concurrency 1.',
                path: 'a.ts',
                line: 5,
                sources: [0],
              },
            ]
          : [],
      })
    }
    return result({ findings: [] })
  }
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return { headSha: 'd'.repeat(40), plan: scenario.plan ?? PLAN }
    },
    skip: async (reason: string) => void skipped.push(reason),
    abort: async () => undefined,
    preview: async () => ({ verdict: 'Approve', reviews: [] }),
    plugins: async () => ({
      enabled: [],
      installs: scenario.installs ?? [
        { name: 'ratchet-workflows', installPath: fixture('plugins/skills') },
      ],
    }),
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    rulePlugins: scenario.rulePlugins ?? ['ratchet-workflows'],
    targets: scenario.targetSettings,
    exec,
    references,
  } as unknown as ReviewSteps
  const outcome = await runReview(steps, {
    repo: 'acme/widgets',
    pr: 4,
    out,
    tree: '/tree',
    jobs: 1,
    ...(scenario.requesterPoints === undefined ? {} : { focus: scenario.requesterPoints }),
  })
  const review =
    outcome.summary.review === null
      ? null
      : JSON.parse(readFileSync(join(out, 'review.json'), 'utf8'))
  const report = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'))
  const reportMd = readFileSync(join(out, 'report.md'), 'utf8')
  return { outcome, out, calls, review, report, reportMd, skipped }
}

const RUN_DIR = /review-targets-[A-Za-z0-9]+/gu
const REFS_DIR = /refs-targets-[A-Za-z0-9]+/gu
const norm = (text: string) => text.replace(RUN_DIR, 'RUN').replace(REFS_DIR, 'REFS')

describe('targeted checks raised by the reviewer', () => {
  it('offers only name and when to selection, uses target framing in focus and verifier, and posts only findings', async () => {
    const run = await runScenario({
      selectedTargets: ['unneeded-concurrency-guard', 'unknown-ignored'],
      focusStatus: 'does_not_hold',
    })
    expect(run.outcome.ok).toBe(true)
    const selectCall = run.calls.find((c) => c.tools === '')!
    expect(selectCall.prompt).toContain(`- unneeded-concurrency-guard: ${TARGET_WHEN}`)
    expect(selectCall.prompt).not.toContain(TARGET_POINT)
    expect(JSON.parse(selectCall.schema).properties).toHaveProperty('targets')

    const focusCall = run.calls.find(isFocusCall)!
    expect(focusCall.prompt).toContain('# Targeted checks')
    expect(focusCall.prompt).toContain(TARGET_POINT)
    expect(focusCall.prompt).not.toContain('written by the party being reviewed')

    const verifierCall = run.calls.find((c) => c.prompt.includes('VERIFIER prompt text'))!
    expect(verifierCall.prompt).toContain('## Focus checks')
    expect(verifierCall.prompt).toContain('"origin": "target:unneeded-concurrency-guard"')

    expect(run.review.findings).toEqual([
      expect.objectContaining({ pillar: 'focus', title: 'Unneeded compare-and-set guard' }),
    ])
    expect(run.review.focus).toEqual([
      {
        point: TARGET_POINT,
        origin: 'target:unneeded-concurrency-guard',
        status: 'does_not_hold',
        basis: 'Ordering key with concurrency 1 serialises runs.',
        path: 'a.ts',
        line: 5,
      },
    ])
    expect(focusSection(run.review.focus)).toEqual([])
    const header = renderHeader(run.review, 'd'.repeat(40))
    expect(run.review.findings.map((finding: { title: string }) => finding.title)).toContain(
      'Unneeded compare-and-set guard',
    )
    expect(header).not.toContain('Unneeded compare-and-set guard')
    expect(header).not.toContain('Requested checks')
    expect(run.report.focus).toEqual(run.review.focus)
    const verifier = JSON.parse(readFileSync(join(run.out, 'verifier.json'), 'utf8'))
    expect(verifier.checks).toEqual(['target:unneeded-concurrency-guard'])
    expect(run.reportMd).toContain('Targets selected: unneeded-concurrency-guard')
    expect(run.reportMd).toContain('### Focus checks')
    expect(run.reportMd).toContain('[target:unneeded-concurrency-guard] **does_not_hold**')
  })

  it('leaves no trace in the posted review when a target holds or is not_checked, while recording it in review.json and report', async () => {
    for (const focusStatus of ['holds', 'not_checked'] as const) {
      const run = await runScenario({
        selectedTargets: ['unneeded-concurrency-guard'],
        focusStatus,
      })
      expect(run.review.findings).toEqual([])
      expect(run.review.focus).toEqual([
        expect.objectContaining({
          origin: 'target:unneeded-concurrency-guard',
          status: focusStatus,
        }),
      ])
      const header = renderHeader(run.review, 'd'.repeat(40))
      expect(header).not.toContain('Requested checks')
      expect(header).not.toContain('unneeded-concurrency-guard')
      expect(run.reportMd).toContain(`[target:unneeded-concurrency-guard] **${focusStatus}**`)
    }
  })

  it('runs requester points in one focus call and each selected target in its own, listing only requester points in Requested checks', async () => {
    const run = await runScenario({
      requesterPoints: ['the retry loop is bounded'],
      selectedTargets: ['unneeded-concurrency-guard'],
      focusStatus: 'holds',
    })
    const focusCalls = run.calls.filter(isFocusCall)
    expect(focusCalls).toHaveLength(2)
    const prompts = focusCalls.map((call) => call.prompt)
    expect(prompts.filter((prompt) => prompt.includes('# Requested checks'))).toHaveLength(1)
    expect(prompts.filter((prompt) => prompt.includes('# Targeted checks'))).toHaveLength(1)
    expect(prompts.some((prompt) => prompt.includes('# Focus checks'))).toBe(false)
    expect(run.review.focus).toEqual([
      expect.objectContaining({ origin: 'requester', point: 'the retry loop is bounded' }),
      expect.objectContaining({ origin: 'target:unneeded-concurrency-guard', point: TARGET_POINT }),
    ])
    const [block] = focusSection(run.review.focus)
    expect(block).toContain('Requested checks: 1 ok')
    expect(block).toContain('the retry loop is bounded')
    expect(block).not.toContain(TARGET_POINT)
  })

  it('keeps every prompt and schema after selection byte-identical when no target is selected and no focus file is given', async () => {
    const noneSelected = await runScenario({ selectedTargets: [] })
    const allDisabled = await runScenario({ targetSettings: { disabled: 'all' } })
    const afterSelect = (calls: Call[]) =>
      calls.filter((c) => c.tools !== '').map((c) => ({ prompt: norm(c.prompt), schema: c.schema }))
    expect(noneSelected.calls.some(isFocusCall)).toBe(false)
    expect(afterSelect(noneSelected.calls)).toEqual(afterSelect(allDisabled.calls))
    expect(noneSelected.review.focus).toBeUndefined()
    expect(noneSelected.report.focus).toBeUndefined()
  })

  it('selects targets when rulePlugins is empty, and degrades cleanly if that target-only call fails', async () => {
    const picked = await runScenario({
      rulePlugins: [],
      selectedTargets: ['unneeded-concurrency-guard'],
      focusStatus: 'holds',
    })
    expect(picked.outcome.ok).toBe(true)
    const selectCall = picked.calls.find((c) => c.tools === '')!
    expect(selectCall.prompt).toContain('## Targeted checks')
    expect(selectCall.prompt).not.toContain('## Installed rule skills')
    expect(picked.calls.some(isFocusCall)).toBe(true)

    const failed = await runScenario({ rulePlugins: [], failSelection: true })
    expect(failed.outcome.ok).toBe(true)
    expect(failed.calls.some(isFocusCall)).toBe(false)
    expect(failed.review.focus).toBeUndefined()
  })

  it('never offers or runs targets in light or skipped reviews, while keeping requester points in light reviews', async () => {
    const light: ReviewPlan = { ...PLAN, mode: 'light', effort: 'low' }
    const lightNoReq = await runScenario({
      plan: light,
      selectedTargets: ['unneeded-concurrency-guard'],
    })
    expect(lightNoReq.calls.find((c) => c.tools === '')?.prompt).not.toContain('## Targeted checks')
    expect(lightNoReq.calls.some(isFocusCall)).toBe(false)

    const lightWithReq = await runScenario({
      plan: light,
      requesterPoints: ['keep light requester check'],
      selectedTargets: ['unneeded-concurrency-guard'],
    })
    const focusCall = lightWithReq.calls.find(isFocusCall)!
    expect(focusCall.prompt).toContain('# Requested checks')
    expect(focusCall.prompt).not.toContain(TARGET_POINT)
    expect(lightWithReq.review.focus).toEqual([
      expect.objectContaining({ origin: 'requester', point: 'keep light requester check' }),
    ])

    const skippedReview = await runScenario({
      plan: { ...PLAN, mode: 'skip', skipReason: 'Lockfile only.', pillars: [] },
    })
    expect(skippedReview.calls).toEqual([])
    expect(skippedReview.skipped).toEqual(['Lockfile only.'])
  })

  it('records targets dropped by the 20-point cap in report.json and report.md', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `req ${i}`)
    const run = await runScenario({
      requesterPoints: twenty,
      selectedTargets: ['unneeded-concurrency-guard'],
      focusStatus: 'holds',
    })
    expect(run.report.droppedTargets).toEqual(['unneeded-concurrency-guard'])
    expect(run.reportMd).toContain(
      'Targets dropped by the 20-point cap: unneeded-concurrency-guard.',
    )
    expect(run.calls.find(isFocusCall)?.prompt).not.toContain(TARGET_POINT)

    const targets = [
      { name: 'first', when: 'W1', point: 'T1' },
      { name: 'second', when: 'W2', point: 'T2' },
    ]
    const combined = combineFocusPoints(twenty.slice(0, 19), targets)
    expect(combined.points).toHaveLength(20)
    expect(combined.points[19]).toEqual({ point: 'T1', origin: 'target:first' })
    expect(combined.droppedTargets).toEqual(['second'])
    expect(pickTargets(targets, ['missing', 'second'])).toEqual([targets[1]])
    expect(pickTargets(targets, undefined)).toEqual([])
  })

  it('degrades cleanly when selection omits targets', async () => {
    const omitted = await runScenario({ selectedTargets: undefined })
    expect(omitted.outcome.ok).toBe(true)
    expect(omitted.calls.some(isFocusCall)).toBe(false)
  })

  describe('declared by a rule skill', () => {
    const DECLARED = 'ratchet-workflows:lint:alpha'
    const BODY = 'Claim to test: the rule reports every shape it claims to.'
    const install = () =>
      installOf('ratchet-workflows', {
        lint: {
          checks: {
            'alpha.md': checkFile('alpha', 'A change to a lint rule.', BODY),
            'clash.md': checkFile(
              'unneeded-concurrency-guard',
              'Plugin clash.',
              'Plugin clash body.',
            ),
            'broken.md': 'no frontmatter\n',
          },
        },
      })

    it('offers the check after the built-in ones, runs it in its own call and attributes the finding to it', async () => {
      const run = await runScenario({
        installs: [install()],
        selectedTargets: [DECLARED, 'unneeded-concurrency-guard'],
        focusStatus: 'does_not_hold',
      })
      expect(run.outcome.ok).toBe(true)
      const selectCall = run.calls.find((c) => c.tools === '')!
      const lines = selectCall.prompt.split('\n').filter((line) => line.startsWith('- '))
      expect(lines.slice(-3)).toEqual([
        `- unneeded-concurrency-guard: ${TARGET_WHEN}`,
        `- ${DECLARED}: A change to a lint rule.`,
        '- ratchet-workflows:lint:unneeded-concurrency-guard: Plugin clash.',
      ])
      expect(selectCall.prompt).not.toContain(BODY)

      const focusCalls = run.calls.filter(isFocusCall)
      expect(focusCalls).toHaveLength(2)
      const declared = focusCalls.find((call) => call.prompt.includes(BODY))!
      expect(declared.prompt).toContain(
        '"source": "ratchet-workflows:lint (review-checks/alpha.md)"',
      )
      for (const call of focusCalls) expect(call.prompt).not.toContain('/review-checks/')
      expect(declared.prompt).not.toContain(TARGET_POINT)
      const builtIn = focusCalls.find((call) => call.prompt.includes(TARGET_POINT))!
      expect(builtIn.prompt).not.toContain('"source"')

      expect(run.review.focus).toEqual([
        expect.objectContaining({ origin: `target:${DECLARED}`, point: BODY }),
        expect.objectContaining({ origin: 'target:unneeded-concurrency-guard' }),
      ])
      expect(run.reportMd).toContain(`[target:${DECLARED}] **does_not_hold**`)
      expect(run.reportMd).toContain(`Targets selected: ${DECLARED}, unneeded-concurrency-guard`)
      const verifier = run.calls.find((c) => c.prompt.includes('VERIFIER prompt text'))!
      expect(verifier.prompt).toContain(`"origin": "target:${DECLARED}"`)
    })

    it('records an ignored declaration in skills.json and the report, and the review goes on', async () => {
      const run = await runScenario({ installs: [install()], selectedTargets: [DECLARED] })
      expect(run.outcome.ok).toBe(true)
      const line = expect.stringContaining(
        'broken.md: target file must begin with YAML frontmatter; ignored',
      )
      const saved = JSON.parse(readFileSync(join(run.out, 'skills.json'), 'utf8'))
      expect(saved.ignoredTargets).toEqual([line])
      expect(run.report.skillSelection.ignoredTargets).toEqual([line])
      expect(run.reportMd).toMatch(
        /Targeted check declaration: .*broken\.md: target file must begin/u,
      )
    })

    it('lists a review-checks path that is a file and still reviews, and reads no declaration when every check is off', async () => {
      const broken = () => {
        const plugin = install()
        const path = join(plugin.installPath, 'skills/lint/review-checks')
        rmSync(path, { recursive: true })
        writeFileSync(path, 'not a directory')
        return plugin
      }
      const run = await runScenario({
        installs: [broken()],
        selectedTargets: ['unneeded-concurrency-guard'],
      })
      expect(run.outcome.ok).toBe(true)
      expect(run.report.skillSelection.ignoredTargets).toEqual([
        expect.stringContaining('review-checks: could not be listed ('),
      ])
      expect(run.calls.some(isFocusCall)).toBe(true)

      const off = await runScenario({
        installs: [broken()],
        targetSettings: { disabled: 'all' },
      })
      expect(off.outcome.ok).toBe(true)
      expect(off.report.skillSelection.ignoredTargets).toBeUndefined()
    })

    it('switches a check off by its identifier or by its bare name, each leaving the other', async () => {
      const byId = await runScenario({
        installs: [install()],
        targetSettings: { disabled: [DECLARED] },
        selectedTargets: [DECLARED],
      })
      const idPrompt = byId.calls.find((c) => c.tools === '')!.prompt
      expect(idPrompt).not.toContain(`- ${DECLARED}:`)
      expect(idPrompt).toContain('- unneeded-concurrency-guard:')
      expect(idPrompt).toContain('- ratchet-workflows:lint:unneeded-concurrency-guard:')
      expect(byId.calls.some(isFocusCall)).toBe(false)

      const byName = await runScenario({
        installs: [install()],
        targetSettings: { disabled: ['unneeded-concurrency-guard'] },
      })
      const namePrompt = byName.calls.find((c) => c.tools === '')!.prompt
      expect(namePrompt).not.toContain(`- unneeded-concurrency-guard: ${TARGET_WHEN}`)
      expect(namePrompt).toContain('- ratchet-workflows:lint:unneeded-concurrency-guard:')
    })

    it('reads nothing from a plugin that rulePlugins does not list, and leaves the prompt as it was', async () => {
      const unlisted = installOf('unlisted', { lint: { checks: { 'a.md': checkFile('a') } } })
      const withExtra = await runScenario({
        installs: [{ name: 'ratchet-workflows', installPath: fixture('plugins/skills') }, unlisted],
      })
      const plain = await runScenario({})
      const selectOf = (calls: Call[]) => norm(calls.find((c) => c.tools === '')!.prompt)
      expect(selectOf(withExtra.calls)).toBe(selectOf(plain.calls))
      expect(withExtra.report.skillSelection.ignoredTargets).toBeUndefined()
    })
  })
})
