import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

import type { JudgedCandidate, ReplyCandidate } from '../review/replies/candidates.mts'
import { breakingChangeRule } from '../review/replies/judge.mts'
import { buildRepliesPrompt } from '../review/replies/judge-prompt.mts'
import { MAX_CANDIDATES } from '../review/replies/select.mts'
import {
  fitSince,
  FIXED_PROMPT_BYTES,
  otherDiffs,
  PROMPT_BYTES,
  SINCE_FILES_MAX,
  SINCE_OTHER_CHARS,
} from './command-replies-others.mts'

const references = fileURLToPath(new URL('../../skills/review/references', import.meta.url))
const ARG_LIMIT = 131_072
const range = { reviewed: 'a'.repeat(40), head: 'b'.repeat(40) }
const finding = (text: string, reply = 'Fixed.') => ({
  path: 'src/a.test.ts',
  finding: text,
  replies: [{ text: reply }],
})

describe('otherDiffs', () => {
  const git = vi.fn(async (args: string[]) => `diff of ${args.at(-1)}`)

  it('reads the changed files the finding or a reply names, except its own', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      finding('Fix the code in src/parse.ts.', 'Done in src/lib.ts too.'),
      ['src/a.test.ts', 'src/parse.ts', 'src/lib.ts', 'src/unrelated.ts'],
    )
    expect(found.map((item) => item.path)).toEqual(['src/parse.ts', 'src/lib.ts'])
  })

  it('does not match a name that is only part of a longer file name', async () => {
    const found = await otherDiffs(git, '/tree', range, finding('See command-run.mts.'), [
      'run.mts',
      'command-run.mts',
    ])
    expect(found.map((item) => item.path)).toEqual(['command-run.mts'])
  })

  it('reads a full path before a same-named file, so the named fix keeps the budget', async () => {
    const big = vi.fn(async (args: string[]) =>
      args.at(-1) === 'src/bar/index.ts' ? 'x'.repeat(SINCE_OTHER_CHARS) : 'the fix',
    )
    const found = await otherDiffs(big, '/tree', range, finding('Fix src/foo/index.ts.'), [
      'src/bar/index.ts',
      'src/foo/index.ts',
    ])
    expect(found[0]).toEqual({ path: 'src/foo/index.ts', diff: 'the fix' })
    expect(found[1]?.path).toBe('src/bar/index.ts')
  })

  it('reads the exactly named path before a longer path that ends with it', async () => {
    const big = vi.fn(async (args: string[]) =>
      args.at(-1) === 'src/index.ts' ? 'x'.repeat(SINCE_OTHER_CHARS) : 'the fix',
    )
    const found = await otherDiffs(big, '/tree', range, finding('Fix tools/src/index.ts.'), [
      'src/index.ts',
      'tools/src/index.ts',
    ])
    expect(found[0]).toEqual({ path: 'tools/src/index.ts', diff: 'the fix' })
    expect(found[1]?.path).toBe('src/index.ts')
  })

  it('finds a renamed file by the old path the finding names', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      finding('Fix src/old.ts.'),
      ['src/new.ts', 'src/unrelated.ts'],
      new Map([['src/new.ts', 'src/old.ts']]),
    )
    expect(found.map((item) => item.path)).toEqual(['src/new.ts'])
  })

  it('finds the file that replaced the anchored file when the text does not name it', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      { path: 'src/old.ts', finding: 'This is wrong.', replies: [{ text: 'Fixed.' }] },
      ['src/old.ts', 'src/new.ts', 'src/unrelated.ts'],
      new Map([['src/new.ts', 'src/old.ts']]),
    )
    expect(found.map((item) => item.path)).toEqual(['src/new.ts'])
  })

  it('reads only the named files for a finding with no anchored file', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      { path: null, finding: 'Fix src/parse.ts.', replies: [] },
      ['src/parse.ts', 'src/unrelated.ts'],
    )
    expect(found.map((item) => item.path)).toEqual(['src/parse.ts'])
  })

  it('matches names in the whole finding comment, not only the cut text', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      { ...finding('cut text'), mentions: ['src/late.ts'] },
      ['src/late.ts'],
    )
    expect(found.map((item) => item.path)).toEqual(['src/late.ts'])
  })

  it('matches names a long reply holds past the cut', async () => {
    const found = await otherDiffs(
      git,
      '/tree',
      range,
      {
        ...finding('cut text'),
        replies: [{ text: `${'x '.repeat(750)} [cut]`, mentions: ['src/late.ts'] }],
      },
      ['src/late.ts'],
    )
    expect(found.map((item) => item.path)).toEqual(['src/late.ts'])
  })

  it('skips an unchanged file and one whose diff git cannot read', async () => {
    const some = vi.fn(async (args: string[]) => {
      if (args.at(-1) === 'bad.ts') throw new Error('bad')
      return args.at(-1) === 'empty.ts' ? '  \n' : 'ok'
    })
    const found = await otherDiffs(
      some,
      '/tree',
      range,
      finding('See bad.ts, empty.ts and good.ts.'),
      ['bad.ts', 'empty.ts', 'good.ts'],
    )
    expect(found).toEqual([{ path: 'good.ts', diff: 'ok' }])
  })

  it('cuts the diffs to one total size', async () => {
    const big = vi.fn(async () => 'x'.repeat(SINCE_OTHER_CHARS - 10))
    const found = await otherDiffs(big, '/tree', range, finding('One.ts Two.ts Three.ts'), [
      'One.ts',
      'Two.ts',
      'Three.ts',
    ])
    expect(found.map((item) => item.path)).toEqual(['One.ts', 'Two.ts'])
    expect(found[1]?.diff.endsWith('\n[cut]')).toBe(true)
  })
})

const worst = (): ReplyCandidate[] =>
  Array.from({ length: MAX_CANDIDATES }, (_, at) => ({
    thread: `T${at}`,
    severity: 'high',
    pillar: 'correctness',
    title: 'T'.repeat(200),
    path: 'src/a.ts',
    line: 1,
    finding: 'f'.repeat(2000),
    mentions: Array.from({ length: 50 }, (_, name) => `src/dir/file-${name}.ts`),
    replies: Array.from({ length: 5 }, () => ({ url: 'u'.repeat(100), text: '"\\\n'.repeat(500) })),
    sinceDiff: '"\n'.repeat(4000),
    sinceOtherDiffs: [{ path: 'src/b.ts', diff: '"\n'.repeat(SINCE_OTHER_CHARS / 2) }],
  }))
const longPaths = () =>
  Array.from({ length: SINCE_FILES_MAX }, (_, at) => `src/${'deep/'.repeat(30)}file-${at}.ts`)

describe('fitSince and the prompt budget', () => {
  const rule = breakingChangeRule(references) as string
  const prompt = (candidates: readonly JudgedCandidate[], files: readonly string[]) =>
    Buffer.byteLength(buildRepliesPrompt(rule, candidates, files))

  it('keeps the fixed part of the prompt inside its reserve', () => {
    expect(prompt([], [])).toBeLessThan(FIXED_PROMPT_BYTES)
  })

  it('builds a prompt under the single-argument limit at every cap', () => {
    const fit = fitSince(worst(), longPaths())
    expect(prompt(fit.candidates, fit.files)).toBeLessThan(PROMPT_BYTES)
    expect(prompt(fit.candidates, fit.files)).toBeLessThan(ARG_LIMIT)
    expect(fit.cut.length).toBeGreaterThan(0)
  })

  it('trims the other files diffs first, then the file list, then the thread diffs', () => {
    const diffsOnly = fitSince(
      worst().map((item) => ({ ...item, sinceDiff: 'd', mentions: [], replies: [{ text: 'ok' }] })),
      ['a.ts'],
    )
    expect(diffsOnly.files).toEqual(['a.ts'])
    expect(diffsOnly.cut.some((note) => note.includes('other files'))).toBe(true)
    const files = fitSince(worst().slice(0, 1), longPaths())
    expect(files.cut).toEqual([])
    const trimmedList = fitSince(
      worst().map((item) => ({ ...item, sinceDiff: 'd', sinceOtherDiffs: [] })),
      longPaths().flatMap((path) => [path, `${path}.more`, `${path}.again`, `${path}.third`]),
    )
    expect(trimmedList.cut[0]).toContain('changed-file list')
    expect(trimmedList.files.length).toBeLessThan(800)
    expect(
      fitSince(worst(), longPaths()).cut.some((note) => note.includes('a reply of thread')),
    ).toBe(true)
  })

  it('changes nothing for a small push', () => {
    const small = worst()
      .slice(0, 1)
      .map((item) => ({ ...item, sinceDiff: 'd' }))
    expect(fitSince(small, ['a.ts'])).toMatchObject({ files: ['a.ts'], cut: [] })
  })

  it('does not carry the mentions into the prompt', () => {
    const [kept] = fitSince(worst().slice(0, 1), []).candidates
    expect(kept).not.toHaveProperty('mentions')
    const [replied] = fitSince(
      [{ ...worst()[0]!, replies: [{ text: 'r', mentions: ['a.ts'] }] }],
      [],
    ).candidates
    expect(replied?.replies[0]).toEqual({ text: 'r' })
  })

  it('passes a question as it is', () => {
    const asked = { thread: 'Q', question: 'Cap?', why: 'W', replies: [] }
    expect(fitSince([asked], [])).toMatchObject({ candidates: [asked], cut: [] })
  })
})
