import { describe, expect, it } from 'vitest'

import { stepProblems } from './step-check.mts'
import { modelConfigProblems } from './models-check.mts'

const claude = (model: string) => ({ harness: 'claude', model })
const grok = (model: string) => ({ harness: 'grok', model })
const freeGrok = (model: string) => ({ harness: 'grok', model })

describe('stepProblems', () => {
  it.each(['select', 'learnings', 'replies', 'pillar.history', 'evidence'])(
    'allows best effort for %s and still requires outside-read consent',
    (step) => {
      const agy = { harness: 'agy', model: 'm' }
      expect(stepProblems(step, [agy])).toEqual([
        expect.stringContaining('reads outside the checkout'),
      ])
      expect(stepProblems(step, [{ ...agy, readsOutsideCheckout: true }])).toEqual([])
      expect(stepProblems(step, [grok('grok-4')])).toEqual([])
      expect(stepProblems(step, [agy, claude('haiku')])).toEqual([])
    },
  )

  it.each(['verifier', 'verifier.light', 'replies'])(
    'bars a free model, fallbacks included, from %s',
    (step) => {
      const problems = stepProblems(step, [
        freeGrok('grok-code-free'),
        freeGrok('anthropic/claude-sonnet'),
        freeGrok('grok-code-free'),
      ])
      expect(problems).toEqual([
        `step "${step}" cannot use the free model "grok-code-free"`,
        `step "${step}" cannot use the free model "grok-code-free"`,
      ])
    },
  )

  it('lets a free model run steps that do not judge or approve, and a paid one run the verifier', () => {
    expect(stepProblems('select', [freeGrok('grok-code-free')])).toEqual([])
    expect(stepProblems('pillar.design', [freeGrok('grok-code-free')])).toEqual([])
    expect(stepProblems('verifier', [freeGrok('anthropic/claude-sonnet'), grok('grok-4')])).toEqual(
      [],
    )
  })

  it.each(['pillar.history', 'evidence'])(
    'accepts %s on an opted-in Codex candidate alone',
    (step) => {
      const candidate = { harness: 'codex', model: 'gpt-x' }
      expect(stepProblems(step, [candidate])).toHaveLength(1)
      expect(stepProblems(step, [{ ...candidate, readsOutsideCheckout: true }])).toEqual([])
    },
  )

  it('accepts a shell step when any candidate can run it, in any position', () => {
    expect(stepProblems('pillar.history', [grok('grok-4'), claude('haiku')])).toEqual([])
    expect(stepProblems('evidence', [claude('sonnet'), grok('grok-4')])).toEqual([])
  })

  it('leaves steps without static shell needs to the run-time refusal', () => {
    expect(stepProblems('pillar.correctness', [grok('grok-4')])).toEqual([])
  })
})

describe('modelConfigProblems', () => {
  it('finds a free model a tier carries into the verifier', () => {
    const problems = modelConfigProblems({ tiers: { medium: [freeGrok('grok-code-free')] } })
    expect(problems).toEqual([
      'step "verifier" cannot use the free model "grok-code-free"; set models.steps.verifier to a paid model',
      'step "verifier.light" cannot use the free model "grok-code-free"; set models.steps.verifier.light to a paid model',
      'step "replies" cannot use the free model "grok-code-free"; set models.steps.replies to a paid model',
    ])
  })

  it('finds a history step the default tier resolves to a refusing harness', () => {
    const problems = modelConfigProblems({
      tiers: { small: [{ harness: 'agy', model: 'm' }] },
      steps: { select: 'medium' },
    })
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('step "pillar.history"')
  })

  it('finds a pillars list that reaches history without a history step of its own', () => {
    expect(
      modelConfigProblems({ steps: { pillars: [{ harness: 'agy', model: 'm' }] } }),
    ).toHaveLength(1)
    expect(
      modelConfigProblems({
        steps: { pillars: [{ harness: 'agy', model: 'm' }], 'pillar.history': 'small' },
      }),
    ).toEqual([])
  })

  it('finds nothing in the defaults or a config of paid models', () => {
    expect(modelConfigProblems({})).toEqual([])
    expect(
      modelConfigProblems({
        tiers: { large: [freeGrok('anthropic/claude-opus'), claude('opus')] },
        steps: { select: [freeGrok('grok-code-free')] },
      }),
    ).toEqual([])
  })
})
