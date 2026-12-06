import { describe, expect, it } from 'vitest'

import { followUpRounds } from './follow-up-rounds-option.mts'

describe('followUpRounds', () => {
  it('is 0 when the flag is absent or 0', () => {
    expect(followUpRounds({})).toBe(0)
    expect(followUpRounds({ 'follow-up-rounds': '0' })).toBe(0)
  })

  it('reads 1 to 3', () => {
    expect(followUpRounds({ 'follow-up-rounds': '1' })).toBe(1)
    expect(followUpRounds({ 'follow-up-rounds': '3', harness: 'claude' })).toBe(3)
  })

  it.each(['4', '-1', 'two', '', '1.5', '10'])('rejects %j', (value) => {
    expect(() => followUpRounds({ 'follow-up-rounds': value })).toThrow(
      'bench-verifier --follow-up-rounds needs an integer from 0 to 3',
    )
  })

  it('rejects rounds on another harness, whose arm would mix harnesses', () => {
    expect(() => followUpRounds({ 'follow-up-rounds': '1', harness: 'codex' })).toThrow(
      'cannot be used with --harness',
    )
    expect(followUpRounds({ 'follow-up-rounds': '0', harness: 'codex' })).toBe(0)
  })
})
