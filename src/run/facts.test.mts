import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { runFacts } from './facts.mts'
import { stageRun, type RunOverrides } from './fixture-run.mts'

const dirs: string[] = []

function facts(overrides?: RunOverrides) {
  const out = join(mkdtempSync(join(tmpdir(), 'run-facts-')), 'run')
  dirs.push(out)
  stageRun(out, overrides)
  return runFacts(out)
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(join(dir, '..'), { recursive: true, force: true })
})

describe('runFacts', () => {
  it('reports a clean run with its questions and token totals', () => {
    expect(facts()).toEqual({
      questions: 0,
      reviewId: expect.any(String),
      flags: [],
      friction: [],
      fallbacks: [],
      partial: [],
      truncated: [],
      incomplete: [],
      tokens: { input: 150, output: 30 },
    })
  })

  it('names an incomplete review by its reasons and the patches no pillar or subagent read', () => {
    const incomplete = { reasons: [{ pillar: 'rules', kind: 'timeout', detail: 'timed out' }] }
    const out = join(mkdtempSync(join(tmpdir(), 'run-facts-')), 'run')
    dirs.push(out)
    stageRun(out, { report: { incomplete, coverage: { covered: ['src/b.ts'] } } })
    writeFileSync(
      join(out, 'reads.json'),
      JSON.stringify({
        unread: [
          { path: 'src/a.ts', patch: '/run/diff/0001.patch' },
          { path: 'src/b.ts', patch: '/run/diff/0002.patch' },
        ],
      }),
    )
    expect(runFacts(out).incomplete).toEqual([
      'rules timeout: timed out',
      'unread patches (1 of 1): /run/diff/0001.patch',
    ])
  })

  it('lists every unread patch when no coverage pass ran', () => {
    const incomplete = { reasons: [{ pillar: 'design', kind: 'too-large', detail: 'cut' }] }
    const out = join(mkdtempSync(join(tmpdir(), 'run-facts-')), 'run')
    dirs.push(out)
    stageRun(out, { report: { incomplete } })
    writeFileSync(
      join(out, 'reads.json'),
      JSON.stringify({ unread: [{ path: 'src/a.ts', patch: '/run/diff/0001.patch' }] }),
    )
    expect(runFacts(out).incomplete).toEqual([
      'design too-large: cut',
      'unread patches (1 of 1): /run/diff/0001.patch',
    ])
  })

  it('reports a review with no incomplete reason as complete, whatever went unread', () => {
    expect(facts().incomplete).toEqual([])
  })

  it('reads the friction the report kept and drops a bad row', () => {
    const friction = [
      { step: 'verifier', kind: 'tool-denied', what: 'Read of rules/INDEX.md was denied.' },
      { step: '', kind: 'other', what: 'no step' },
    ]
    expect(facts({ report: { friction } }).friction).toEqual([
      { step: 'verifier', kind: 'tool-denied', what: 'Read of rules/INDEX.md was denied.' },
    ])
  })

  it('has no review id for a review that kept none', () => {
    expect(facts({ review: { reviewId: undefined } }).reviewId).toBeNull()
  })

  it('counts the open questions of the review', () => {
    const questions = [{ question: 'Who clears it?', askOf: 'author', why: 'Sets the TTL.' }]
    expect(facts({ review: { questions } }).questions).toBe(1)
  })

  it('lists each flag of the review, an action that is absent being hold', () => {
    const flags = [
      { kind: 'irreversible', concern: 'Drops a column.' },
      { kind: 'design', action: 'notify', concern: 'Odd.', where: 'a.ts:1' },
    ]
    expect(facts({ review: { flags } }).flags).toEqual([
      { kind: 'irreversible', action: 'hold', concern: 'Drops a column.' },
      { kind: 'design', action: 'notify', concern: 'Odd.', where: 'a.ts:1' },
    ])
  })

  it('names a failed pillar, a failed or blocked evidence source and a verifier that did not run', () => {
    const report = {
      pillars: [{ pillar: 'design', error: 'timed out', failedAttempts: [], findings: [] }],
      evidence: {
        error: 'failed twice',
        sources: [
          { name: 'aws', status: 'blocked', queries: [] },
          { name: 'logs', status: 'checked', queries: [] },
        ],
      },
      verifier: null,
    }
    expect(facts({ report }).partial).toEqual([
      'pillar design failed',
      'evidence run failed',
      'evidence source aws blocked',
      'verifier did not run',
    ])
  })

  it('does not call the missing verifier of an approval without a model review a failure', () => {
    const report = { pillars: [], skipped: [], usageByModel: [], verifier: null, mode: 'approve' }
    expect(facts({ report }).partial).toEqual([])
  })

  it('names a cut-short conversation and a stack member whose diff was skipped', () => {
    const stack = { members: [{ number: 3 }, { number: 4, diffSkipped: 'over 20 MB' }] }
    expect(
      facts({ context: { unread: { threads: 12, ownReview: true } }, stack }).truncated,
    ).toEqual([
      '12 older review threads were not read',
      "this reviewer's earlier review was not among the reviews read",
      'diff of stack member #4 was skipped',
    ])
  })
})
