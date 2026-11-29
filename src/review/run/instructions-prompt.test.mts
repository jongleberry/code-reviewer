import { describe, expect, it } from 'vitest'

import { instructionsLines } from './instructions-prompt.mts'
import { buildVerifierRunPrompt, type VerifierInput } from './verify.mts'

const INPUT: VerifierInput = {
  verifierPrompt: 'VERIFIER',
  references: '/refs',
  run: { out: '/run', sinceSha: null, hasRules: true },
  findings: [],
  skipped: [],
  threads: [],
}

describe('instructionsLines', () => {
  it('is empty without a context file', () => {
    expect(instructionsLines(undefined)).toEqual([])
    expect(buildVerifierRunPrompt(INPUT)).not.toContain('Repository instructions')
  })

  it('points the verifier at the quoted repository instructions and tells it to drop contradicting findings', () => {
    const prompt = buildVerifierRunPrompt({ ...INPUT, contextFile: '/run/review-context.md' })
    expect(prompt).toContain('`/run/review-context.md` quotes, under Repository instructions')
    expect(prompt).toContain('override an installed skill')
    expect(prompt).toContain('drop a finding that the repository')
  })
})
