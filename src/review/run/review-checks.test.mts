import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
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
async function run(checks: string[] | undefined) {
  const out = mkdtempSync(join(tmpdir(), 'review-checks-'))
  dirs.push(out)
  const exec: Exec = async (command, args) => {
    if (command === 'git') return ''
    const prompt = args[1] as string
    if (args[args.indexOf('--tools') + 1] === '') {
      return result({ skills: ['ratchet-workflows:documentation'] })
    }
    if (prompt.includes('VERIFIER prompt text')) {
      return result({ summary: 's', pullRequestSummary: 'p', findings: [] })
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
      return { headSha: SHA, plan: PLAN, ...(checks === undefined ? {} : { rules: { checks } }) }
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
  expect((await runReview(steps, options)).ok).toBe(true)
  return JSON.parse(readFileSync(join(out, 'review.json'), 'utf8'))
}

describe('runReview with repository checks', () => {
  it('names them in review.json', async () => {
    expect((await run(['ast-grep', 'oxlint'])).checks).toEqual(['ast-grep', 'oxlint'])
  })

  it('leaves them out when the repository has none, or prepare reported no rules', async () => {
    expect(await run([])).not.toHaveProperty('checks')
    expect(await run(undefined)).not.toHaveProperty('checks')
  })
})
