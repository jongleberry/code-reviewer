import { describe, expect, it } from 'vitest'

import { patchTouches } from './changed.mts'

// Patches as `git diff --unified=0` and the compare API write them, against a thread on old lines
// 12 to 14.
describe('patchTouches', () => {
  it('counts a changed or deleted line of the thread, and lines inserted between two of them', () => {
    expect(patchTouches('@@ -13 +13 @@\n-a\n+b\n', 12, 14)).toBe(true)
    expect(patchTouches('@@ -11,2 +11 @@\n-a\n-b\n+c\n', 12, 14)).toBe(true)
    expect(patchTouches('@@ -12,0 +13,2 @@\n+a\n+b\n', 12, 14)).toBe(true)
  })

  it('does not count lines inserted before or right after the thread, or changes outside it', () => {
    expect(patchTouches('@@ -14,0 +15 @@\n+a\n', 12, 14)).toBe(false)
    expect(patchTouches('@@ -11,0 +12 @@\n+a\n', 12, 14)).toBe(false)
    expect(patchTouches('@@ -0,0 +1 @@\n+a\n', 12, 14)).toBe(false)
    expect(patchTouches('@@ -10,2 +10 @@\n-a\n-b\n+c\n@@ -15 +14 @@\n-d\n+e\n', 12, 14)).toBe(false)
    // A one-line thread has no gap inside it.
    expect(patchTouches('@@ -14,0 +15 @@\n+a\n', 14, 14)).toBe(false)
  })

  it('skips context lines, as the compare API sends them', () => {
    const context = '@@ -11,5 +11,6 @@\n a\n b\n c\n d\n+x\n e\n'
    // The insertion falls between old lines 14 and 15: after the thread.
    expect(patchTouches(context, 12, 14)).toBe(false)
    expect(patchTouches(context, 12, 15)).toBe(true)
    expect(patchTouches('@@ -10,5 +10,5 @@\n a\n b\n-c\n+C\n d\n e\n', 12, 14)).toBe(true)
  })

  it('reads hunks only, past file headers, no-newline notes and a second file', () => {
    const patch = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -20 +20 @@',
      '-a',
      '\\ No newline at end of file',
      '+b',
      'diff --git a/src/b.ts b/src/b.ts',
      '--- a/src/b.ts',
      '+++ b/src/b.ts',
    ].join('\n')
    expect(patchTouches(patch, 12, 14)).toBe(false)
    expect(patchTouches(patch, 20, 20)).toBe(true)
  })
})
