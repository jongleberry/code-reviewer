import { describe, expect, it } from 'vitest'

import { patchTouches } from './changed.mts'

// Hunk headers as `git diff --unified=0` writes them, against a thread on old lines 12 to 14.
describe('patchTouches', () => {
  it('counts a change to a commented line, and lines inserted between two of them', () => {
    expect(patchTouches('@@ -13 +13 @@\n', 12, 14)).toBe(true)
    expect(patchTouches('@@ -11,2 +11 @@\n', 12, 14)).toBe(true)
    expect(patchTouches('@@ -12,0 +13,2 @@\n', 12, 14)).toBe(true)
  })

  it('does not count lines inserted before or right after the thread, or changes outside it', () => {
    expect(patchTouches('@@ -14,0 +15 @@\n', 12, 14)).toBe(false)
    expect(patchTouches('@@ -11,0 +12 @@\n', 12, 14)).toBe(false)
    expect(patchTouches('@@ -0,0 +1 @@\n', 12, 14)).toBe(false)
    expect(patchTouches('@@ -10,2 +10 @@\n@@ -15 +14 @@\n', 12, 14)).toBe(false)
    // A one-line thread has no gap inside it.
    expect(patchTouches('@@ -14,0 +15 @@\n', 14, 14)).toBe(false)
  })
})
