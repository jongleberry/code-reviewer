import { describe, expect, it } from 'vitest'

import { ExecError, type Exec } from '../benchmark/exec.mts'
import { FOLLOW_UP_PILLAR } from '../follow-ups.mts'
import { DEFAULT_MODEL_PLAN } from '../models.mts'
import { createStepWatch } from '../step-watch.mts'
import { verifyWithFollowUps } from './follow-up-step.mts'
import type { VerifierInput } from './verify.mts'

const INPUT: VerifierInput = {
  verifierPrompt: 'VERIFIER',
  references: '/refs',
  run: { out: '/run', sinceSha: null, hasRules: false },
  findings: [],
  skipped: [],
  threads: [],
}

const q = (n: number) => ({ question: `Question ${n}?`, paths: [`src/f${n}.ts`] })
const verifier = (extra: Record<string, unknown> = {}) => ({
  summary: 's',
  pullRequestSummary: 'p',
  findings: [],
  ...extra,
})
const result = (structured: unknown, cost: number) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: cost,
    num_turns: 1,
    structured_output: structured,
  })

type Call = { kind: 'verifier' | 'follow-up'; prompt: string; schema: string }

/** A fake exec: `verifiers` answers the verifier calls in order, `follow` each subagent call by its question. */
function fake(
  verifiers: unknown[],
  follow: (prompt: string) => string = () => result({ answer: 'It is fine (src/a.ts:1).' }, 0.2),
) {
  const calls: Call[] = []
  let at = 0
  const exec: Exec = async (_command, args) => {
    const prompt = args[1] as string
    const schema = args[args.indexOf('--json-schema') + 1] as string
    if (prompt.startsWith('FOLLOW-UP')) {
      calls.push({ kind: 'follow-up', prompt, schema })
      return follow(prompt)
    }
    calls.push({ kind: 'verifier', prompt, schema })
    return result(verifiers[Math.min(at++, verifiers.length - 1)], 0.7)
  }
  return { exec, calls }
}

const step = (rounds: number) => ({ rounds, readPrompt: () => 'FOLLOW-UP prompt text' })
const options = (exec: Exec, extra: object = {}) => ({
  model: 'sonnet' as const,
  mode: 'full' as const,
  tree: '/tree',
  exec,
  ...extra,
})
const kinds = (calls: Call[]) => calls.map((call) => call.kind)

describe('verifyWithFollowUps', () => {
  it('keeps a first-pass fallback after the verifier answers a follow-up', async () => {
    const { exec } = fake([verifier({ followUps: [q(1)] }), verifier()])
    let first = true
    const attempt: Exec = async (...args) => {
      if (!first) return exec(...args)
      first = false
      throw new ExecError('crash', 1, '', null)
    }
    const plan = {
      ...DEFAULT_MODEL_PLAN,
      steps: {
        verifier: [
          { harness: 'claude', model: 'a' },
          { harness: 'claude', model: 'b' },
        ],
      },
    }
    const done = await verifyWithFollowUps(INPUT, options(attempt, { models: { plan } }), step(1))
    expect(done.output.ran).toMatchObject({
      model: 'a',
      skipped: [{ model: 'a', failure: 'crash' }],
    })
  })

  it('runs each question in a fresh subagent and gives the answers to the second verifier call', async () => {
    const { exec, calls } = fake(
      [verifier({ followUps: [q(1), q(2)] }), verifier({ summary: 'second' })],
      (prompt) =>
        result({ answer: prompt.includes('Question 1?') ? 'Answer one.' : 'Answer two.' }, 0.2),
    )
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(kinds(calls)).toEqual(['verifier', 'follow-up', 'follow-up', 'verifier'])
    expect(calls[0]?.prompt).toContain('You may ask up to 3 follow-up questions')
    expect(calls[0]?.schema).toContain('followUps')
    expect(calls[1]?.prompt).toContain('"question": "Question 1?"')
    expect(calls[1]?.prompt).toContain('src/f1.ts')
    const second = calls[3] as Call
    expect(second.prompt).toContain('Answer one.')
    expect(second.prompt).toContain('Answer two.')
    expect(second.prompt).toContain('No follow-up round remains')
    expect(second.schema).not.toContain('followUps')
    expect(done.output.summary).toBe('second')
    expect(done.skipped).toEqual([])
    expect(done.report).toMatchObject({ limit: 1, rounds: 1 })
    expect(done.report?.questions).toEqual([
      { round: 1, question: 'Question 1?', paths: ['src/f1.ts'], answered: true, costUsd: 0.2 },
      { round: 1, question: 'Question 2?', paths: ['src/f2.ts'], answered: true, costUsd: 0.2 },
    ])
    expect(done.report?.costUsd).toBeCloseTo(0.4)
    // Both verifier calls are counted under the verifier.
    expect(done.output.usage.costUsd).toBeCloseTo(1.4)
  })

  it.each([
    { name: 'priced then unpriced', unpriced: 'Question 2?', costUsd: 0.2, partial: true },
    { name: 'unpriced then priced', unpriced: 'Question 1?', costUsd: 0.2, partial: true },
    { name: 'all unpriced', unpriced: 'Question', costUsd: null, partial: false },
  ])('marks the follow-up cost partial for $name', async ({ unpriced, costUsd, partial }) => {
    const { exec } = fake([verifier({ followUps: [q(1), q(2)] }), verifier()], (prompt) =>
      prompt.includes(unpriced)
        ? JSON.stringify({ type: 'result', num_turns: 1, structured_output: { answer: 'ok' } })
        : result({ answer: 'ok' }, 0.2),
    )
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(done.report?.costUsd).toBe(costUsd)
    expect(done.report?.partialCost).toBe(partial ? true : undefined)
  })

  it('keeps the follow-up cost complete when every question is priced', async () => {
    const { exec } = fake([verifier({ followUps: [q(1), q(2)] }), verifier()])
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(done.report?.costUsd).toBeCloseTo(0.4)
    expect(done.report?.partialCost).toBeUndefined()
  })

  it('keeps a known zero cost complete and marks a partial entry as partial', async () => {
    const { exec } = fake([verifier({ followUps: [q(1), q(2)] }), verifier()], (prompt) =>
      prompt.includes('Question 1?')
        ? result({ answer: 'ok' }, 0)
        : JSON.stringify({ type: 'result', num_turns: 1, structured_output: { answer: 'ok' } }),
    )
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(done.report?.questions.map((one) => one.costUsd)).toEqual([0, null])
    expect(done.report).toMatchObject({ costUsd: 0, partialCost: true })
  })

  it('keeps the friction of every verifier call, bounded to what one step may report', async () => {
    const note = (what: string) => ({ kind: 'tool-denied', what })
    const { exec } = fake([
      verifier({ followUps: [q(1)], friction: [note('first')] }),
      verifier({ friction: [note('second'), note('third'), note('fourth')] }),
    ])
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(done.output.friction?.map((entry) => entry.what)).toEqual(['first', 'second', 'third'])
  })

  it('sends at most three questions of a round, whatever the verifier asked', async () => {
    const five = [1, 2, 3, 4, 5].map(q)
    const { exec, calls } = fake([verifier({ followUps: five }), verifier()])
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(kinds(calls)).toEqual(['verifier', 'follow-up', 'follow-up', 'follow-up', 'verifier'])
    expect(done.report?.questions).toHaveLength(3)
  })

  it('runs no more rounds than the setting allows, even when the model keeps asking', async () => {
    const asks = verifier({ followUps: [q(1)] })
    const { exec, calls } = fake([asks, asks, asks, asks])
    const done = await verifyWithFollowUps(INPUT, options(exec), step(2))
    expect(kinds(calls)).toEqual(['verifier', 'follow-up', 'verifier', 'follow-up', 'verifier'])
    expect(calls[2]?.schema).toContain('followUps')
    expect(calls[4]?.schema).not.toContain('followUps')
    expect(done.report).toMatchObject({ limit: 2, rounds: 2 })
    expect(done.report?.questions.map((one) => one.round)).toEqual([1, 2])
    expect(calls[4]?.prompt).toContain('No follow-up round remains')
  })

  it('ignores follow-ups the last call returned although it was not offered them', async () => {
    const asks = verifier({ followUps: [q(1)] })
    const { exec, calls } = fake([asks, asks])
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(kinds(calls)).toEqual(['verifier', 'follow-up', 'verifier'])
    expect(done.output.followUps).toBeUndefined()
  })

  it('stops after one call when the verifier asks nothing, or nothing well formed', async () => {
    const none = fake([verifier()])
    const asked = await verifyWithFollowUps(INPUT, options(none.exec), step(3))
    expect(kinds(none.calls)).toEqual(['verifier'])
    expect(asked.report).toMatchObject({ limit: 3, rounds: 0, questions: [], costUsd: null })

    const bad = fake([verifier({ followUps: 'ask the author', summary: 'kept' })])
    const malformed = await verifyWithFollowUps(INPUT, options(bad.exec), step(1))
    expect(kinds(bad.calls)).toEqual(['verifier'])
    expect(malformed.output.summary).toBe('kept')
  })

  it('makes one call, with no follow-up text, when the rounds are switched off', async () => {
    const { exec, calls } = fake([verifier({ followUps: [q(1)] })])
    const done = await verifyWithFollowUps(INPUT, options(exec), step(0))
    expect(kinds(calls)).toEqual(['verifier'])
    expect(calls[0]?.prompt).not.toContain('## Follow-ups')
    expect(calls[0]?.schema).not.toContain('followUps')
    expect(done.report).toEqual({ limit: 0, rounds: 0, questions: [], costUsd: null, usage: null })
    expect(done.skipped).toEqual([])
  })

  it('makes one call and no report in a light review, whatever the setting', async () => {
    const { exec, calls } = fake([verifier({ followUps: [q(1)] })])
    const done = await verifyWithFollowUps(INPUT, options(exec, { mode: 'light' }), step(3))
    expect(kinds(calls)).toEqual(['verifier'])
    expect(calls[0]?.prompt).not.toContain('## Follow-ups')
    expect(done.report).toBeUndefined()
  })

  it('lists a failed subagent under skipped, tells the verifier it has no answer and goes on', async () => {
    const { exec, calls } = fake([verifier({ followUps: [q(1), q(2)] }), verifier()], (prompt) =>
      prompt.includes('Question 1?') ? 'not json' : result({ answer: 'Answer two.' }, 0.2),
    )
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(kinds(calls).at(-1)).toBe('verifier')
    expect(done.skipped).toEqual([
      {
        pillar: FOLLOW_UP_PILLAR,
        reason: expect.stringMatching(
          /^Follow-up question 1 of round 1 did not run, so the verifier judged without its answer: /u,
        ),
      },
    ])
    expect(done.report?.questions[0]).toMatchObject({ answered: false, error: expect.any(String) })
    expect(done.report?.questions[1]).toMatchObject({ answered: true })
    const second = calls.at(-1) as Call
    expect(second.prompt).toContain('Answer two.')
    expect(second.prompt).toContain('"error"')
  })

  it('treats an answer that is empty or missing as a failed run and counts what it cost', async () => {
    const { exec } = fake([verifier({ followUps: [q(1), q(2)] }), verifier()], (prompt) =>
      result(prompt.includes('Question 1?') ? { answer: '  ' } : null, 0.3),
    )
    const done = await verifyWithFollowUps(INPUT, options(exec), step(1))
    expect(done.skipped).toHaveLength(2)
    expect(done.report?.questions.map((one) => one.error)).toEqual([
      'The follow-up run returned no answer.',
      expect.any(String),
    ])
    expect(done.report?.costUsd).toBeGreaterThanOrEqual(0.3)
  })

  it('stops the review whole when the cost ceiling keeps a subagent from starting', async () => {
    const watch = createStepWatch({ now: () => 0, ceilingUsd: 0.5 })
    const { exec, calls } = fake([verifier({ followUps: [q(1)] }), verifier()])
    await expect(
      verifyWithFollowUps(
        INPUT,
        options(exec, { models: { plan: DEFAULT_MODEL_PLAN, watch } }),
        step(1),
      ),
    ).rejects.toThrow('cost ceiling reached')
    expect(kinds(calls)).toEqual(['verifier'])
  })
})
