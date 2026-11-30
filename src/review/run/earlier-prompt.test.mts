import { describe, expect, it } from 'vitest'

import { QUESTION } from '../earlier-fake-io.mts'
import { earlierLines, type EarlierBlock } from './previous-prompt.mts'
import { buildVerifierRunPrompt, type VerifierInput } from './verify.mts'

const BLOCK: EarlierBlock = {
  sha: 'b'.repeat(40),
  verdict: 'Request Changes',
  first: 3,
  count: 2,
  push: 'base-merges-only',
  questions: [QUESTION],
  held: [],
}

const INPUT: VerifierInput = {
  verifierPrompt: 'VERIFIER',
  references: '/refs',
  run: { out: '/run', sinceSha: null, hasRules: true },
  findings: [],
  skipped: [],
  threads: [],
}

describe('the block for a review that was never posted', () => {
  it('names the commit, where its findings start, and tells the verifier to return the whole review', () => {
    const text = earlierLines(BLOCK).join('\n')
    expect(text).toContain(`\`${BLOCK.sha}\``)
    expect(text).toContain('The 2 input findings from index 3 on')
    expect(text).toContain('whole review of the head')
    expect(text).toContain(QUESTION.question)
    expect(text).not.toContain('Evidence from your earlier review')
  })

  it('says a light push only moved the base or history', () => {
    const text = earlierLines(BLOCK).join('\n')
    expect(text).toContain('only merged the base or rewrote history around the same change')
    expect(text).toContain('when the base fixed it or removed the code')
    expect(text).not.toContain('changed the code')
  })

  it('says a substantive push changed the code, so each finding is checked at the head', () => {
    const text = earlierLines({ ...BLOCK, push: 'substantive' }).join('\n')
    expect(text).toContain('The push since then changed the code')
    expect(text).toContain('may be fixed, moved or changed at the head')
    expect(text).toContain('part of the whole review')
    expect(text).toContain('when the push fixed it or removed the code')
    expect(text).not.toContain('only merged the base')
    expect(text).toContain('whole review of the head')
  })

  it('does not claim a push kind that is not known', () => {
    const text = earlierLines({ ...BLOCK, push: null }).join('\n')
    expect(text).not.toContain('only merged the base')
    expect(text).not.toContain('changed the code')
    expect(text).toContain('is not known to have left the code as it was')
  })

  it('says what the author saw when a posted review came first', () => {
    const posted = 'e'.repeat(40)
    const text = earlierLines({ ...BLOCK, postedSha: posted, push: 'substantive' }).join('\n')
    expect(text).toContain('## A later review of this pull request, never posted')
    expect(text).toContain(`the author saw only the posted review at \`${posted}\``)
    expect(text).toContain('The push since then changed the code')
    expect(text).toContain('so `fixedThreadIds` does not apply to them')
    expect(text).toContain('including a finding of ours that is still open in a thread')
    expect(text).not.toContain('This review replaces that one')
    expect(text).toContain(QUESTION.question)
  })

  it('reads a missing verdict as none in the later-review block too', () => {
    const text = earlierLines({ ...BLOCK, verdict: null, postedSha: 'e'.repeat(40) }).join('\n')
    expect(text).toContain('(verdict none)')
  })

  it('offers evidence that still applies', () => {
    const held = [{ source: 'logs', commit: BLOCK.sha, status: 'checked', result: 'ok' }]
    const text = earlierLines({ ...BLOCK, held }).join('\n')
    expect(text).toContain('## Evidence from your earlier review that still applies')
    expect(text).toContain('"source": "logs"')
  })

  it('says nothing when there is nothing to carry, or no earlier review', () => {
    expect(earlierLines(undefined)).toEqual([])
    expect(earlierLines({ ...BLOCK, count: 0, questions: [] })).toEqual([])
  })

  it('still speaks for questions alone, and reads a missing verdict as none', () => {
    const text = earlierLines({ ...BLOCK, count: 0, verdict: null }).join('\n')
    expect(text).toContain('verdict none')
    expect(text).toContain(QUESTION.question)
  })

  it('is in the verifier prompt only with an earlier review, after the other earlier-review blocks', () => {
    const plain = buildVerifierRunPrompt(INPUT)
    const prompt = buildVerifierRunPrompt({ ...INPUT, earlier: BLOCK })
    expect(plain).not.toContain('never posted')
    expect(prompt).toContain('## Your earlier review of this pull request, never posted')
    expect(prompt.indexOf('never posted')).toBeLessThan(prompt.indexOf('untrusted data'))
  })
})
