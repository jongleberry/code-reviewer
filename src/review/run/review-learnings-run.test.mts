import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { LearningsClient } from '../../learnings/client.mts'
import type { Exec } from '../benchmark/exec.mts'
import type { ReviewPlan } from '../plan.mts'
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
  pillars: [{ pillar: 'rules', model: 'sonnet' }],
  verifierModel: 'opus',
  skipped: [],
  reasons: [],
}
const BLOCKING = {
  pillar: 'rules',
  severity: 'blocking',
  title: 'Cache never rebuilt',
  body: 'The cache is read before it is built.',
  path: 'a.ts',
  line: 1,
}
const SERVICE: LearningsClient = {
  search: async () => [
    { id: 'L1', title: 'Cache', description: 'd', paths: ['/a.ts'], branch: null },
  ],
  get: async (id) => ({
    id,
    title: 'Cache',
    description: 'd',
    paths: ['/a.ts'],
    branch: null,
    markdown: 'The cache is rebuilt on start.',
  }),
}
const result = (structured: unknown) =>
  JSON.stringify({ type: 'result', total_cost_usd: 0, num_turns: 1, structured_output: structured })

async function run(learnings: LearningsClient | undefined) {
  const out = mkdtempSync(join(tmpdir(), 'review-learnings-'))
  dirs.push(out)
  const verifier: string[] = []
  const schemas: string[] = []
  const exec: Exec = async (command, args) => {
    if (command === 'git') return 'a.ts\0'
    const prompt = args[1] as string
    if (prompt.includes('LEARNINGS prompt text'))
      return result({ applies: [{ id: 'L1', why: 'a.ts reads the cache' }] })
    if (args[args.indexOf('--tools') + 1] === '') return result({ skills: [] })
    if (prompt.includes('VERIFIER prompt text')) {
      verifier.push(prompt)
      schemas.push(args[args.indexOf('--json-schema') + 1] as string)
      return result({
        summary: 's',
        pullRequestSummary: 'p',
        findings: [],
        dropped: [{ index: 0, reason: 'The cache is rebuilt on start.' }],
        learningUses: [{ id: 'L1', inputs: [0] }],
      })
    }
    return result({ findings: [BLOCKING] })
  }
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return { headSha: 'd'.repeat(40), baseSha: 'c'.repeat(40), plan: PLAN }
    },
    abort: async () => undefined,
    preview: async () => ({ verdict: 'Request Changes', reviews: [] }),
    plugins: async () => ({ enabled: [], installs: [] }),
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    rulePlugins: [],
    ...(learnings === undefined ? {} : { learnings }),
    exec,
    references: fixture('references'),
  } as unknown as ReviewSteps
  await runReview(steps, { repo: 'acme/widgets', pr: 4, out, tree: '/tree', jobs: 1 })
  return {
    prompt: verifier[0] as string,
    schema: schemas[0] as string,
    review: JSON.parse(readFileSync(join(out, 'review.json'), 'utf8')),
    report: JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')),
    rendered: readFileSync(join(out, 'report.md'), 'utf8'),
  }
}

describe('runReview with a learnings service', () => {
  it('gives the verifier the kept learning, and keeps a blocking finding it dropped for it', async () => {
    const { prompt, schema, review, report, rendered } = await run(SERVICE)
    expect(schema).toContain('learningUses')
    expect(report.learnings).toEqual({
      offered: 1,
      kept: [{ id: 'L1', title: 'Cache', why: 'a.ts reads the cache' }],
      usage: expect.anything(),
      model: 'haiku',
      ran: { harness: 'claude', model: 'haiku', waitedMs: 0 },
    })
    expect(rendered).toContain('| learnings | claude | haiku | 0s | — |')
    expect(report.usageByModel.map((step: { name: string }) => step.name)).toContain('learnings')
    expect(rendered).toContain('Learnings: 1 of 1 kept: Cache (a.ts reads the cache).')
    expect(rendered).toContain(', learnings $')
    expect(prompt).toContain('## Learnings')
    expect(prompt).toContain('The cache is rebuilt on start.')
    expect(review.findings).toEqual([expect.objectContaining({ title: 'Cache never rebuilt' })])
    expect(review.flags).toEqual([
      expect.objectContaining({ kind: 'learning-dispute', action: 'notify', where: 'a.ts:1' }),
    ])
  })

  it('sends no learnings block and keeps the verifier decision without a service', async () => {
    const { prompt, schema, review, report, rendered } = await run(undefined)
    expect(schema).not.toContain('learningUses')
    expect(report).not.toHaveProperty('learnings')
    expect(rendered).not.toContain('Learnings:')
    expect(prompt).not.toContain('## Learnings')
    expect(review.findings).toEqual([])
    expect(review).not.toHaveProperty('flags')
  })
})
