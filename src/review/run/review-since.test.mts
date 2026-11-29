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

const fixture = (name: string) => fileURLToPath(new URL(name, import.meta.url))
const SINCE_DIFF = [
  'diff --git a/src/changed.ts b/src/changed.ts',
  '--- a/src/changed.ts',
  '+++ b/src/changed.ts',
  '@@ -4 +4,2 @@',
].join('\n')
const base = { pillar: 'correctness', body: 'b' }
const FOUND = [
  { ...base, severity: 'low', title: 'low in changed', path: 'src/changed.ts', line: 5 },
  { ...base, severity: 'low', title: 'low unchanged', path: 'src/same.ts', line: 63 },
  { ...base, severity: 'medium', title: 'medium unchanged', path: 'src/same.ts', line: 9 },
  { ...base, severity: 'high', title: 'high unchanged', path: 'src/same.ts', line: 20 },
]

function plan(sinceSha: string | null): ReviewPlan {
  return {
    upToDate: false,
    mode: 'light',
    effort: 'low',
    sinceSha,
    pillars: [{ pillar: 'correctness', model: 'sonnet' }],
    verifierModel: 'sonnet',
    skipped: [],
    reasons: [],
  }
}
const result = (structured: unknown) =>
  JSON.stringify({ type: 'result', total_cost_usd: 0, num_turns: 1, structured_output: structured })

async function run(sinceSha: string | null) {
  const out = mkdtempSync(join(tmpdir(), 'review-since-'))
  dirs.push(out)
  const exec: Exec = async (command, args) => {
    if (command === 'git') return args.includes('-U0') ? SINCE_DIFF : ''
    const prompt = args[1] as string
    if (args[args.indexOf('--tools') + 1] === '') return result({ skills: [] })
    if (prompt.includes('VERIFIER prompt text')) {
      const findings = FOUND.map((finding, index) => ({ ...finding, sources: [index] }))
      return result({ summary: 's', pullRequestSummary: 'p', findings })
    }
    return result({ findings: FOUND })
  }
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      mkdirSync(join(out, 'since'), { recursive: true })
      writeFileSync(join(out, 'since', 'INDEX.md'), '- changed.ts')
      writeFileSync(join(out, 'since.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return { headSha: 'd'.repeat(40), baseSha: 'c'.repeat(40), plan: plan(sinceSha) }
    },
    abort: async () => undefined,
    preview: async () => ({ verdict: 'Request Changes', reviews: [] }),
    plugins: async () => ({
      enabled: [{ id: 'ratchet-workflows@m', version: '1' }],
      installs: [{ name: 'ratchet-workflows', installPath: fixture('./fixtures/plugins/skills') }],
    }),
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    approvalCheck: false,
    rulePlugins: ['ratchet-workflows'],
    stateDir: out,
    exec,
    references: fixture('./fixtures/references'),
  } as unknown as ReviewSteps
  const res = await runReview(steps, { repo: 'acme/widgets', pr: 4, out, tree: '/tree', jobs: 1 })
  if (!res.ok) throw new Error(JSON.stringify(res.summary))
  const review = JSON.parse(readFileSync(join(out, 'review.json'), 'utf8')) as {
    findings: { title: string }[]
  }
  return review.findings.map((finding) => finding.title)
}

describe('runReview of a follow-up', () => {
  it('reports a new low or medium only on code changed since the last review', async () => {
    expect(await run('1'.repeat(40))).toEqual(['low in changed', 'high unchanged'])
  })

  it('leaves a first review unchanged', async () => {
    expect(await run(null)).toHaveLength(4)
  })
})
