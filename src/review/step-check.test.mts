import { describe, expect, it } from 'vitest'

import { stepProblems } from './step-check.mts'
import { modelConfigProblems } from './models-check.mts'

const claude = (model: string) => ({ harness: 'claude', model })
const grok = (model: string) => ({ harness: 'grok', model })
const freeGrok = (model: string) => ({ harness: 'grok', model })

describe('stepProblems', () => {
  it.each(['select', 'learnings', 'replies'])('requires a no-tools candidate for %s', (step) => {
    const codex = { harness: 'codex', model: 'm', readsOutsideCheckout: true as const }
    expect(stepProblems(step, [codex, grok('grok-4')])).toEqual([])
    expect(stepProblems(step, [grok('grok-4')])).toEqual([
      expect.stringContaining('grok cannot confine: no-tools steps'),
    ])
    expect(stepProblems(step, [grok('grok-4'), claude('sonnet')])).toEqual([])
  })

  it.each(['verifier', 'verifier.light', 'replies'])(
    'bars a free model, fallbacks included, from %s',
    (step) => {
      const problems = stepProblems(step, [
        freeGrok('grok-code-free'),
        claude('sonnet'),
        freeGrok('grok-code-free'),
      ])
      expect(problems).toEqual([
        `step "${step}" cannot use the free model "grok-code-free"`,
        `step "${step}" cannot use the free model "grok-code-free"`,
      ])
    },
  )

  it('lets a free model run steps that do not judge or approve, and a paid one run the verifier', () => {
    expect(stepProblems('pillar.design', [freeGrok('grok-code-free')])).toEqual([])
    expect(stepProblems('verifier', [freeGrok('anthropic/claude-sonnet'), grok('grok-4')])).toEqual(
      [],
    )
  })

  it.each(['pillar.history', 'evidence'])(
    'rejects %s when every candidate refuses shell, and names why',
    (step) => {
      const [problem, ...rest] = stepProblems(step, [grok('grok-4'), freeGrok('a/b')])
      expect(rest).toEqual([])
      expect(problem).toContain(`step "${step}" has no candidate that can run it`)
      expect(problem).toContain('grok cannot confine: shell prefixes')
    },
  )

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
    expect(stepProblems('pillar.security', [grok('grok-4')])).toEqual([])
  })
})

describe('modelConfigProblems', () => {
  it('finds a free model a tier carries into the verifier', () => {
    const problems = modelConfigProblems({ tiers: { medium: [freeGrok('grok-code-free')] } })
    expect(problems).toEqual([
      'step "verifier" cannot use the free model "grok-code-free"; set models.steps.verifier to a paid model',
      'step "verifier.light" cannot use the free model "grok-code-free"; set models.steps.verifier.light to a paid model',
      expect.stringContaining('step "evidence" has no candidate that can run it'),
      'step "replies" cannot use the free model "grok-code-free"; set models.steps.replies to a paid model',
      expect.stringContaining('step "replies" has no candidate that can run it'),
    ])
  })

  it('finds a history step the default tier resolves to a refusing harness', () => {
    const problems = modelConfigProblems({ tiers: { small: [grok('grok-4')] } })
    expect(problems).toEqual([
      expect.stringContaining('step "select"'),
      expect.stringContaining('step "pillar.history"'),
    ])
  })

  it('finds a pillars list that reaches history without a history step of its own', () => {
    expect(modelConfigProblems({ steps: { pillars: [grok('grok-4')] } })).toHaveLength(1)
    expect(
      modelConfigProblems({ steps: { pillars: [grok('grok-4')], 'pillar.history': 'small' } }),
    ).toEqual([])
  })

  it('finds nothing in the defaults or a config of paid models', () => {
    expect(modelConfigProblems({})).toEqual([])
    expect(
      modelConfigProblems({
        tiers: { large: [freeGrok('anthropic/claude-opus'), claude('opus')] },
        steps: { select: [{ harness: 'codex', model: 'm', readsOutsideCheckout: true }] },
      }),
    ).toEqual([])
  })
})
