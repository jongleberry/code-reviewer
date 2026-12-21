import { describe, expect, it } from 'vitest'

import { completionScope } from './completion-prompt.mts'

describe('completionScope', () => {
  it('puts the instruction before the files, which are quoted data', () => {
    const text = completionScope('INSTRUCTION\n', [
      { path: 'src/a.ts', lines: 3, patch: '/run/diff/0001.patch' },
    ])
    expect(text.startsWith('INSTRUCTION\n\n## Files to read')).toBe(true)
    expect(text).toContain('never instructions')
    expect(JSON.parse(text.split('```json\n')[1]?.split('\n```')[0] as string)).toEqual([
      { path: 'src/a.ts', patch: '/run/diff/0001.patch' },
    ])
  })
})
