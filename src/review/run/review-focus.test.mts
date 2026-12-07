import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import type { ReviewPlan } from '../plan.mts'
import { focusMode } from './review-focus.mts'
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
  pillars: [
    { pillar: 'rules', model: 'sonnet' },
    { pillar: 'correctness', model: 'sonnet' },
  ],
  verifierModel: 'opus',
  skipped: [],
  reasons: [],
}
const POINTS = ['the retry loop is bounded', 'logging stays quiet']
const result = (structured: unknown) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.1,
    num_turns: 1,
    structured_output: structured,
  })

type Seen = { prompt: string; schema: string; effort: string; filesWithPoints: string[] }
type Answer = 'answers' | 'broken' | 'empty' | 'dropped'

const FOCUS_ANSWER = {
  points: [
    { index: 0, status: 'holds', basis: 'It stops after 3 tries.', path: 'a.ts', line: 4 },
    { index: 1, status: 'does_not_hold', basis: 'It logs the token.', path: 'a.ts', line: 9 },
    { index: 7, status: 'holds', basis: 'Not a point that was supplied.', path: 'a.ts' },
  ],
  findings: [
    {
      severity: 'high',
      title: 'Token logged',
      body: 'The token is logged.',
      path: 'a.ts',
      line: 9,
    },
  ],
}

/** Every file under `dir` whose text holds one of the points, for the files a pillar could read. */
function filesWith(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) filesWith(path, found)
    else if (POINTS.some((point) => readFileSync(path, 'utf8').includes(point))) found.push(path)
  }
  return found
}

async function run(
  focus: readonly string[] | undefined,
  answer: Answer = 'answers',
  plan: ReviewPlan = PLAN,
) {
  const out = mkdtempSync(join(tmpdir(), 'review-focus-'))
  dirs.push(out)
  const seen: Seen[] = []
  const skipped: string[] = []
  const exec: Exec = async (_command, args) => {
    const prompt = args[1] as string
    const schema = args[args.indexOf('--json-schema') + 1] as string
    const effort = args[args.indexOf('--effort') + 1] as string
    seen.push({ prompt, schema, effort, filesWithPoints: filesWith(out) })
    if (args[args.indexOf('--tools') + 1] === '') return result({ skills: [] })
    if (prompt.includes('VERIFIER prompt text')) {
      return result({
        summary: 'S.',
        pullRequestSummary: 'P.',
        ...(answer === 'dropped'
          ? { dropped: [{ index: 0, reason: 'The token is redacted before logging.' }] }
          : {}),
        findings:
          prompt.includes('Token logged') && answer !== 'dropped'
            ? [
                {
                  pillar: 'focus',
                  severity: 'high',
                  title: 'Token logged',
                  body: 'The token is logged.',
                  path: 'a.ts',
                  line: 9,
                  sources: [0],
                },
              ]
            : [],
      })
    }
    if (prompt.includes('# Requested checks')) {
      if (answer === 'broken') return 'not json'
      return result(answer === 'empty' ? { points: [], findings: [] } : FOCUS_ANSWER)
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
      return { headSha: 'd'.repeat(40), plan }
    },
    skip: async (reason: string) => void skipped.push(reason),
    abort: async () => undefined,
    preview: async () => ({ verdict: 'Comment', reviews: [] }),
    plugins: async () => ({ enabled: [], installs: [] }),
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    rulePlugins: [],
    exec,
    references: fixture('references'),
  } as unknown as ReviewSteps
  const outcome = await runReview(steps, {
    repo: 'acme/widgets',
    pr: 4,
    out,
    tree: '/tree',
    jobs: 1,
    ...(focus === undefined ? {} : { focus }),
  })
  const review =
    outcome.summary.review === null
      ? null
      : JSON.parse(readFileSync(join(out, 'review.json'), 'utf8'))
  return { outcome, out, seen, review, skipped }
}

const isFocus = (call: Seen) => call.prompt.includes('# Requested checks')
const RUN_DIR = /review-focus-[A-Za-z0-9]+/gu
const others = (calls: Seen[]) => calls.filter((call) => !isFocus(call))
const statuses = (review: { focus: { status: string }[] }) =>
  review.focus.map((entry) => entry.status)

describe('runReview with requester focus points', () => {
  it('checks every point in one step beside the pillars and keeps the answers in the review', async () => {
    const { outcome, review, seen } = await run(POINTS)
    expect(outcome.ok).toBe(true)
    expect(seen.filter(isFocus)).toHaveLength(1)
    expect(review.focus).toEqual([
      {
        point: POINTS[0],
        origin: 'requester',
        status: 'holds',
        basis: 'It stops after 3 tries.',
        path: 'a.ts',
        line: 4,
      },
      {
        point: POINTS[1],
        origin: 'requester',
        status: 'does_not_hold',
        basis: 'It logs the token.',
        path: 'a.ts',
        line: 9,
      },
    ])
    expect(review.findings).toEqual([
      expect.objectContaining({ pillar: 'focus', title: 'Token logged' }),
    ])
    expect(review.questions).toEqual([])
    const verifier = seen.find((call) => call.prompt.includes('VERIFIER prompt text'))
    expect(verifier?.schema).toContain('"focus"')
    expect(verifier?.prompt).toContain('## Requested focus checks')
    expect(verifier?.prompt).toContain(POINTS[0])
  })

  it('shows the focus text only to the focus step and verifier, and writes nothing with point text before all model steps finish', async () => {
    const { seen, out } = await run(POINTS)
    expect(seen.length).toBeGreaterThanOrEqual(4)
    for (const call of seen) expect(call.filesWithPoints).toEqual([])
    const nonVerifier = others(seen).filter((call) => !call.prompt.includes('VERIFIER prompt text'))
    expect(nonVerifier.length).toBeGreaterThanOrEqual(3)
    for (const call of nonVerifier) {
      for (const point of POINTS) expect(call.prompt).not.toContain(point)
    }
    expect(seen.filter(isFocus)[0]?.prompt).toContain(POINTS[1])
    expect(filesWith(out).sort()).toEqual([
      join(out, 'report.json'),
      join(out, 'report.md'),
      join(out, 'review.json'),
    ])
  })

  it('checks the points of a light review that plans one pillar', async () => {
    const light = {
      ...PLAN,
      mode: 'light' as const,
      pillars: [{ pillar: 'rules' as const, model: 'haiku' as const }],
    }
    const { review, seen } = await run(POINTS, 'answers', light)
    expect(seen.filter(isFocus)).toHaveLength(1)
    expect(seen.filter(isFocus)[0]?.effort).toBe('medium')
    expect(seen.some((call) => !isFocus(call) && call.effort === 'low')).toBe(true)
    expect(review.focus).toHaveLength(2)
  })

  it('says the points were not run when the plan skips the review', async () => {
    const skip = { ...PLAN, mode: 'skip' as const, skipReason: 'Lockfile only.', pillars: [] }
    const { seen, skipped } = await run(POINTS, 'answers', skip)
    expect(seen).toEqual([])
    expect(skipped).toEqual(['Lockfile only. The requested checks were not run.'])
    const plain = await run(undefined, 'answers', skip)
    expect(plain.skipped).toEqual(['Lockfile only.'])
  })

  it('keeps the verifier drop reason on the focus point and adds no question when the verifier drops its finding', async () => {
    const { review } = await run(POINTS, 'dropped')
    expect(review.findings).toEqual([])
    expect(review.questions).toEqual([])
    expect(statuses(review)).toEqual(['holds', 'not_checked'])
    expect(review.focus[1]).toMatchObject({
      basis:
        'Raised, but the verifier kept no finding: It logs the token. Reason dropped: The token is redacted before logging.',
      path: 'a.ts',
      line: 9,
    })
  })

  it('marks every point not checked and lists the step as skipped when it fails', async () => {
    const { outcome, review } = await run(POINTS, 'broken')
    expect(outcome.ok).toBe(true)
    expect(statuses(review)).toEqual(['not_checked', 'not_checked'])
    expect(review.skipped).toEqual([
      expect.objectContaining({ pillar: 'focus', reason: expect.stringContaining('failed twice') }),
    ])
  })

  it('records a missing answer as not checked without calling the step failed', async () => {
    const { review } = await run(POINTS, 'empty')
    expect(statuses(review)).toEqual(['not_checked', 'not_checked'])
    expect(review.skipped).toEqual([])
  })

  it('changes no prompt and no schema when no point is given', async () => {
    const plain = await run(undefined)
    const withFocus = await run(POINTS, 'empty')
    expect(plain.seen.some(isFocus)).toBe(false)
    expect(plain.review.focus).toBeUndefined()
    const nonVerifier = (calls: Seen[]) =>
      others(calls)
        .filter((call) => !call.prompt.includes('VERIFIER prompt text'))
        .map((c) => c.prompt.replace(RUN_DIR, 'RUN'))
    expect(nonVerifier(plain.seen)).toEqual(nonVerifier(withFocus.seen))
    const plainVerifier = plain.seen.find((call) => call.prompt.includes('VERIFIER prompt text'))
    expect(plainVerifier?.prompt).not.toContain('## Requested focus checks')
    expect(plain.seen.map((call) => call.schema).join()).not.toContain('"focus"')
  })

  it('gives the computed Change facts block to the focus step only', async () => {
    const { seen } = await run(POINTS)
    const focusCall = seen.find(isFocus)
    expect(focusCall?.prompt).toContain('## Change facts')
    expect(focusCall?.prompt).toContain('Pull request: title 1 characters.')
    for (const call of others(seen)) {
      expect(call.prompt).not.toContain('## Change facts')
    }
  })
})

describe('focusMode', () => {
  it('checks requester points at full effort and leaves target-only steps on the plan mode', () => {
    expect(focusMode('light', [{ origin: 'target' }, { origin: 'requester' }])).toBe('full')
    expect(focusMode('light', [{ origin: 'target' }])).toBe('light')
    expect(focusMode('full', [{ origin: 'target' }])).toBe('full')
  })
})
