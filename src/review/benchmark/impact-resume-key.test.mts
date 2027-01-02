import { expect, it, vi } from 'vitest'

import type { EvalCase } from './cases.mts'
import { verifierRunInputs } from './verifier-input.mts'

const guidance = vi.hoisted(() => ({ text: 'first wording' }))

vi.mock(import('../run/impact-prompt.mts'), async (importOriginal) => ({
  ...(await importOriginal()),
  impactLines: () => [guidance.text],
}))

const key = (item: object) =>
  verifierRunInputs(
    { id: 'c', expected: [], ...item } as unknown as EvalCase,
    { findings: [], real: [], planted: [] },
    { verifierPrompt: 'V', model: 'sonnet', maxTurns: 5 },
    'r',
  )

it('re-runs a saved result after an edit to the impact guidance, only for a case asked for it', () => {
  const asked = { expectedImpact: ['ordinary'] }
  const before = [key(asked), key({})]
  guidance.text = 'second wording'
  expect(key(asked)).not.toBe(before[0])
  expect(key({})).toBe(before[1])
})
