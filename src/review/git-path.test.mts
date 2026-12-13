import { describe, expect, it } from 'vitest'
import { unquoteGitPath } from './git-path.mts'
describe('unquoteGitPath', () => {
  it('decodes octal escapes as UTF-8 bytes and leaves an ordinary path alone', () => {
    expect(unquoteGitPath(String.raw`src/caf\303\251.ts`)).toBe('src/café.ts')
    expect(unquoteGitPath(String.raw`a\tb\"c\\d.ts`)).toBe('a\tb"c\\d.ts')
    expect(unquoteGitPath('src/plain.ts')).toBe('src/plain.ts')
  })
})
