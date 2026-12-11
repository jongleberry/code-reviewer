import { fileURLToPath } from 'node:url'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseReviewInput } from '../finding.mts'
import type { ReviewPlan } from '../plan.mts'
import { approveReview, LOCKFILE_APPROVAL } from './review-approve.mts'
import { runReview } from './review.mts'
import type { ReviewSteps } from './review-support.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const SHA = 'd'.repeat(40)
const PLAN: ReviewPlan = {
  upToDate: false,
  mode: 'approve',
  effort: 'low',
  sinceSha: null,
  pillars: [],
  verifierModel: 'haiku',
  skipped: [{ pillar: 'rules', reason: 'Approved without a model review.' }],
  reasons: ['Dependabot pull request that changes only lockfiles: approved without a review.'],
}

function run(focus?: readonly string[], dependencies?: unknown) {
  const out = mkdtempSync(join(tmpdir(), 'approve-'))
  dirs.push(out)
  if (dependencies !== undefined) {
    writeFileSync(join(out, 'dependencies.json'), JSON.stringify(dependencies))
  }
  const preview = vi.fn(async () => ({
    verdict: 'Approve',
    event: 'APPROVE',
    warnings: [],
    tooLong: [],
    reviews: [{ event: 'APPROVE', commit_id: SHA, body: 'Body.', comments: [] }],
  }))
  const steps = { preview } as unknown as ReviewSteps
  const base = {
    repo: 'acme/widgets',
    pr: 4,
    title: 'Bump x',
    headSha: SHA,
    effort: PLAN.effort,
    mode: PLAN.mode,
  }
  const done = approveReview(steps, PLAN, base, out, focus)
  return { out, preview, done }
}

const readJson = (out: string, name: string) => JSON.parse(readFileSync(join(out, name), 'utf8'))

describe('approveReview', () => {
  it('writes a review with no findings that says no model reviewed it, and runs no model', async () => {
    const { out, preview, done } = run()
    const outcome = await done
    expect(outcome.summary).toMatchObject({
      claimed: true,
      mode: 'approve',
      verdict: 'Approve',
      findings: { blocking: 0, high: 0, medium: 0, low: 0 },
      costUsd: 0,
    })
    const review = parseReviewInput(readJson(out, 'review.json'))
    expect(review).toMatchObject({ effort: 'low', skipped: [], findings: [], questions: [] })
    expect(review.summary).toBe(LOCKFILE_APPROVAL)
    expect(review.summary).toContain('without a model review')
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ findings: [] }), SHA)
    expect(readJson(out, 'report.json')).toMatchObject({ mode: 'approve', verdict: 'Approve' })
  })

  it('is what runReview does for an approve plan: no skip, no abort, no model', async () => {
    const out = mkdtempSync(join(tmpdir(), 'approve-run-'))
    dirs.push(out)
    writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'Bump x' }))
    const [skip, abort, exec] = [vi.fn(), vi.fn(), vi.fn()]
    const steps = {
      claim: vi.fn(async () => ({ claimed: true })),
      prepare: vi.fn(async () => ({ headSha: SHA, plan: PLAN })),
      skip,
      abort,
      exec,
      preview: vi.fn(async () => ({ warnings: [], reviews: [] })),
      references: fileURLToPath(new URL('./fixtures/references', import.meta.url)),
    } as unknown as ReviewSteps
    const outcome = await runReview(steps, {
      repo: 'acme/widgets',
      pr: 4,
      out,
      tree: '/t',
      jobs: 1,
    })
    expect(outcome.summary).toMatchObject({ mode: 'approve', verdict: 'Approve' })
    expect(skip).not.toHaveBeenCalled()
    expect(abort).not.toHaveBeenCalled()
    expect(exec).not.toHaveBeenCalled()
  })

  it('keeps what prepare found the pull request depends on in the review and the report', async () => {
    const dependency = { on: '#42', kind: 'stack-parent', state: 'open', why: 'Stacked on it.' }
    const { out, done } = run(undefined, [dependency])
    await done
    expect(readJson(out, 'review.json').dependencies).toEqual([dependency])
    expect(readJson(out, 'report.json').dependencies).toEqual([dependency])
  })

  it('says the requested checks were not run when focus points were given', async () => {
    const { out, done } = run(['check the cache'])
    await done
    expect(readJson(out, 'review.json').summary).toContain('The requested checks were not run.')
  })
})
