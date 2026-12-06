import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import { DEFAULT_MODEL_PLAN } from '../models.mts'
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
  verifierModel: 'sonnet',
  skipped: [],
  reasons: [],
}
const result = (structured: unknown, cost: number) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: cost,
    num_turns: 1,
    structured_output: structured,
  })
const ASKS = {
  summary: 's',
  pullRequestSummary: 'p',
  findings: [],
  followUps: [{ question: 'Does the lock cover it?', paths: ['a.ts'] }],
}
const SETTLED = { summary: 'Settled.', pullRequestSummary: 'p', findings: [] }

async function run(options: {
  rounds?: number
  follow?: (prompt: string) => string
  answers?: unknown[]
}) {
  const out = mkdtempSync(join(tmpdir(), 'review-follow-ups-'))
  dirs.push(out)
  const verifierAnswers = options.answers ?? [ASKS, SETTLED]
  let verifierCalls = 0
  const exec: Exec = async (_command, args) => {
    const prompt = args[1] as string
    if (args[args.indexOf('--tools') + 1] === '') {
      return result({ skills: [] }, 0.01)
    }
    if (prompt.includes('FOLLOW-UP prompt text')) {
      return (options.follow ?? (() => result({ answer: 'Yes (a.ts:3).' }, 0.2)))(prompt)
    }
    if (prompt.includes('VERIFIER prompt text')) {
      return result(verifierAnswers[Math.min(verifierCalls++, verifierAnswers.length - 1)], 1)
    }
    return result({ findings: [] }, 0.1)
  }
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return { headSha: 'd'.repeat(40), plan: PLAN }
    },
    abort: vi.fn(async () => undefined),
    preview: async () => ({ verdict: 'Comment', warnings: [], tooLong: [], reviews: [] }),
    plugins: async () => ({ enabled: [], installs: [] }),
    evidence: async () => ({ sources: [], readGuide: async () => 'guide' }),
    rulePlugins: [],
    approvalCheck: false,
    ...(options.rounds === undefined ? {} : { followUps: { rounds: options.rounds } }),
    models: { plan: DEFAULT_MODEL_PLAN },
    exec,
    references: fixture('references'),
  } as unknown as ReviewSteps
  const outcome = await runReview(steps, { repo: 'acme/widgets', pr: 4, out, tree: '/t', jobs: 1 })
  const read = (name: string) => readFileSync(join(out, name), 'utf8')
  return {
    outcome,
    report: JSON.parse(read('report.json')),
    markdown: read('report.md'),
    review: JSON.parse(read('review.json')),
  }
}

describe('runReview follow-up rounds', () => {
  it('runs the question and answers the verifier, and reports the round, its cost and the total', async () => {
    const { outcome, report, markdown } = await run({ rounds: 1 })
    expect(outcome.ok).toBe(true)
    expect(report.summary).toBe('Settled.')
    expect(report.followUps).toMatchObject({
      limit: 1,
      rounds: 1,
      questions: [{ round: 1, question: 'Does the lock cover it?', answered: true, costUsd: 0.2 }],
    })
    expect(markdown).toContain('### Follow-up rounds')
    expect(markdown).toContain('follow-ups $0.2000')
    // pillar 0.1 + both verifier calls 2 + subagent 0.2.
    expect(markdown).toContain('Total: $2.3000')
    expect(JSON.stringify(report)).toContain('"follow-ups"')
  })

  it('lists a failed subagent as skipped and still finishes the review', async () => {
    const { outcome, report, review } = await run({ rounds: 1, follow: () => 'not json' })
    expect(outcome.ok).toBe(true)
    expect(report.followUps.questions[0]).toMatchObject({ answered: false })
    expect(review.skipped).toEqual([
      expect.objectContaining({ pillar: 'follow-up', reason: expect.stringContaining('round 1') }),
    ])
  })

  it('makes no extra call and reports it switched off with 0 rounds', async () => {
    const { report, markdown } = await run({ rounds: 0 })
    expect(report.followUps).toMatchObject({ limit: 0, rounds: 0 })
    expect(markdown).toContain('Switched off.')
    expect(markdown).not.toContain('follow-ups $')
  })

  it('is off for a review whose steps carry no follow-up setting', async () => {
    const { report } = await run({})
    expect(report.followUps).toMatchObject({ limit: 0, rounds: 0 })
  })

  it('reports no questions when the verifier asked none', async () => {
    const { report, markdown } = await run({ rounds: 2, answers: [SETTLED] })
    expect(report.followUps).toMatchObject({ limit: 2, rounds: 0, questions: [] })
    expect(markdown).toContain('Ran 0 of at most 2 rounds, 0 questions to subagents, cost unknown.')
    expect(markdown).not.toContain('follow-ups $')
  })
})
