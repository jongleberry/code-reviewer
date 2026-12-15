import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { gitReader } from '../rules/reader.mts'
import { input, skill } from '../rules/stage-fixture.mts'
import { ruleSummary, stageRuleSources } from '../rules/stage.mts'
import type { ReviewPlan } from '../plan.mts'
import { runReview, type ReviewSteps } from './review.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const SHA = 'e'.repeat(40)
const PLAN: ReviewPlan = {
  upToDate: false,
  mode: 'light',
  effort: 'low',
  sinceSha: null,
  pillars: [{ pillar: 'correctness', model: 'sonnet' }],
  verifierModel: 'sonnet',
  skipped: [],
  reasons: [],
}
const result = (structured: unknown) =>
  JSON.stringify({ type: 'result', total_cost_usd: 0, num_turns: 1, structured_output: structured })

/** Runs a review with a fake `claude`; `checks` is what `prepare` reported in `rules.checks`. */
async function run(checks: string[] | undefined, fail = false, listed?: string[]) {
  const out = mkdtempSync(join(tmpdir(), 'review-checks-'))
  dirs.push(out)
  const linked = join(out, 'rules', 'linked')
  const warning = 'lib: fetch failed. Using local origin/main.'
  const grants: string[][] = []
  const exec: Exec = async (command, args) => {
    if (command === 'git') return ''
    const prompt = args[1] as string
    if (args[args.indexOf('--tools') + 1] === '') {
      return result({ skills: ['ratchet-workflows:documentation'] })
    }
    grants.push(args.slice(args.indexOf('--add-dir')))
    expect(existsSync(linked)).toBe(true)
    if (prompt.includes('VERIFIER prompt text')) {
      return result({ summary: 's', pullRequestSummary: 'p', findings: [] })
    }
    return result({ findings: [] })
  }
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      const reader = gitReader('/repo', 'base', async (args) => {
        if (args.includes('ls-tree')) return [...(listed ?? []), 'skills/x/SKILL.md'].join('\0')
        if (args.at(-1) === 'base:skills/x/SKILL.md') return skill('x', 'Repo skill')
        throw new Error('unreadable blob')
      })
      const staged = await stageRuleSources(
        out,
        input({ repo: { reader, refLabel: 'base' }, related: [] }),
      )
      mkdirSync(linked, { recursive: true })
      if (fail) throw new Error('prepare failed')
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return {
        headSha: SHA,
        plan: PLAN,
        ...(checks === undefined
          ? {}
          : { rules: { ...ruleSummary(staged), checks, warnings: [warning] } }),
      }
    },
    preview: async () => ({ verdict: 'Approve', reviews: [] }),
    plugins: async () => ({
      enabled: [],
      installs: [{ name: 'ratchet-workflows', installPath: fixture('plugins/skills') }],
    }),
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    rulePlugins: ['ratchet-workflows'],
    exec,
    references: fixture('references'),
  } as unknown as ReviewSteps
  const options = { repo: 'acme/widgets', pr: 4, out, tree: '/tree', jobs: 1 }
  const outcome = await runReview(steps, options)
  expect(existsSync(linked)).toBe(false)
  if (fail) return { outcome }
  expect(outcome.ok).toBe(true)
  expect(grants).toEqual([
    ['--add-dir', out],
    ['--add-dir', out, fixture('references')],
  ])
  if (checks)
    expect(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).friction).toEqual([
      { step: 'prepare', kind: 'missing-context', what: warning },
    ])
  return {
    review: JSON.parse(readFileSync(join(out, 'review.json'), 'utf8')),
    report: readFileSync(join(out, 'report.md'), 'utf8'),
  }
}

describe('runReview with repository checks', () => {
  it('removes staged code even when preparation fails', async () => {
    expect((await run([], true)).outcome).toMatchObject({
      ok: false,
      summary: { error: 'prepare failed' },
    })
  })

  it('reports incomplete rules when git lists an instruction but cannot read it', async () => {
    const { report } = await run([], false, ['src/AGENTS.md'])
    expect(report).toContain('Review rules were incomplete')
    expect(report).toContain('src/AGENTS.md')
  })

  it('does not flag a repository without instructions', async () => {
    expect((await run([], false, [])).report).not.toContain('Review rules were incomplete')
  })

  it('names them in review.json', async () => {
    expect((await run(['ast-grep', 'oxlint'])).review.checks).toEqual(['ast-grep', 'oxlint'])
  })

  it('leaves them out when the repository has none, or prepare reported no rules', async () => {
    expect((await run([])).review).not.toHaveProperty('checks')
    expect((await run(undefined)).review).not.toHaveProperty('checks')
  })
})
