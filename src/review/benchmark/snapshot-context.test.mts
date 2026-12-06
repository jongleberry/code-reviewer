import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { stageRuleSources } from '../rules/stage.mts'
import { CONTEXT_DIR, writeContext } from './snapshot-context.mts'

let dir: string
let outside: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tree-'))
  outside = mkdtempSync(join(tmpdir(), 'outside-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

const DIFF = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n'

describe('writeContext', () => {
  it('replaces a .review symlink from the checkout with a real directory', async () => {
    mkdirSync(join(outside, 'rules/repo'), { recursive: true })
    writeFileSync(join(outside, 'rules/repo/keep.md'), 'keep')
    symlinkSync(outside, join(dir, CONTEXT_DIR))

    writeContext(dir, 'title', DIFF, 'body')
    await stageRuleSources(join(dir, CONTEXT_DIR), {
      changedPaths: ['a.ts'],
      diff: DIFF,
      related: [],
      missing: [],
    })

    expect(lstatSync(join(dir, CONTEXT_DIR)).isDirectory()).toBe(true)
    expect(existsSync(join(dir, CONTEXT_DIR, 'pr.md'))).toBe(true)
    expect(existsSync(join(dir, CONTEXT_DIR, 'rules/INDEX.md'))).toBe(true)
    expect(readFileSync(join(outside, 'rules/repo/keep.md'), 'utf8')).toBe('keep')
    expect(existsSync(join(outside, 'pr.md'))).toBe(false)
    expect(existsSync(join(outside, 'rules/INDEX.md'))).toBe(false)
  })

  it('replaces a .review file from the checkout with a real directory', () => {
    writeFileSync(join(dir, CONTEXT_DIR), 'not a directory')
    writeContext(dir, 'title', DIFF, 'body')
    expect(existsSync(join(dir, CONTEXT_DIR, 'pr.md'))).toBe(true)
  })

  it('keeps an existing real .review directory', () => {
    mkdirSync(join(dir, CONTEXT_DIR))
    writeFileSync(join(dir, CONTEXT_DIR, 'context.md'), 'notes')
    writeContext(dir, 'title', DIFF, 'body')
    expect(readFileSync(join(dir, CONTEXT_DIR, 'context.md'), 'utf8')).toBe('notes')
  })
})
