import { describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import type { Finding } from '../finding.mts'
import { changedSince, dropUnchanged, keepChangedCode, parseChangedLines } from './since-filter.mts'

const DIFF = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -10,2 +10,3 @@',
  '@@ -40 +41 @@',
  'diff --git a/src/gone.ts b/src/gone.ts',
  '--- a/src/gone.ts',
  '+++ /dev/null',
  '@@ -1,3 +0,0 @@',
  'diff --git a/src/del.ts b/src/del.ts',
  '--- a/src/del.ts',
  '+++ b/src/del.ts',
  '@@ -20,2 +19,0 @@',
].join('\n')

const finding = (over: Partial<Finding>): Finding => ({
  pillar: 'correctness',
  severity: 'low',
  title: 't',
  body: 'b',
  path: 'src/a.ts',
  line: 11,
  side: 'RIGHT',
  ...over,
})

describe('parseChangedLines', () => {
  it('reads the new-side range of each hunk and skips a deleted file', () => {
    const changed = parseChangedLines(DIFF)
    expect(changed.get('src/a.ts')).toEqual([
      [10, 12],
      [41, 41],
    ])
    expect(changed.get('src/del.ts')).toEqual([[19, 19]])
    expect(changed.get('src/gone.ts')).toEqual([])
  })

  it('reads an added `++` or removed `--` line inside a hunk as content, not a header', () => {
    const changed = parseChangedLines(
      [
        'diff --git a/c.ts b/c.ts',
        '--- a/c.ts',
        '+++ b/c.ts',
        '@@ -1 +1 @@',
        '--- x',
        '+++ counter',
        '@@ -9 +9,2 @@',
      ].join('\n'),
    )
    expect([...changed.keys()]).toEqual(['c.ts'])
    expect(changed.get('c.ts')).toEqual([
      [1, 1],
      [9, 10],
    ])
  })

  it('merges a repeated path and skips a header with no path on either side', () => {
    const changed = parseChangedLines(
      [
        'diff --git a/n b/n',
        '--- /dev/null',
        '+++ /dev/null',
        'diff --git a/a.ts b/a.ts',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -1 +1 @@',
        'diff --git a/a.ts b/a.ts',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -7 +7 @@',
      ].join('\n'),
    )
    expect([...changed.entries()]).toEqual([
      [
        'a.ts',
        [
          [1, 1],
          [7, 7],
        ],
      ],
    ])
  })

  it('decodes a path git quotes', () => {
    const changed = parseChangedLines(
      [
        'diff --git "a/say \\"hi\\"\\t\\303\\251.ts" "b/say \\"hi\\"\\t\\303\\251.ts"',
        '--- "a/say \\"hi\\"\\t\\303\\251.ts"',
        '+++ "b/say \\"hi\\"\\t\\303\\251.ts"',
        '@@ -1 +1 @@',
      ].join('\n'),
    )
    expect([...changed.keys()]).toEqual(['say "hi"\té.ts'])
  })
})

describe('dropUnchanged', () => {
  const changed = parseChangedLines(DIFF)
  const run = (
    findings: Finding[],
    sources = findings.map((_, i) => [i]),
    count = findings.length,
  ) => dropUnchanged({ findings, sources }, changed, count)

  it('drops a new low or medium outside the changed range, and its sources', () => {
    const { output, dropped } = run([
      finding({ path: 'src/other.ts' }),
      finding({ severity: 'medium', line: 90 }),
      finding({ title: 'kept' }),
      finding({ path: 'src/gone.ts', line: 2 }),
    ])
    expect(output.findings.map((f) => f.title)).toEqual(['kept'])
    expect(output.sources).toEqual([[2]])
    expect(dropped).toHaveLength(3)
  })

  it('keeps a high or blocking finding on unchanged code', () => {
    const { output } = run([
      finding({ path: 'src/other.ts', severity: 'high' }),
      finding({ line: 90, severity: 'blocking' }),
    ])
    expect(output.findings).toHaveLength(2)
  })

  it('keeps a finding inside the changed range, within the margin, or on the left side', () => {
    const { output } = run([
      finding({ line: 12 }),
      finding({ line: 44 }),
      finding({ startLine: 8, line: 9 }),
      finding({ side: 'LEFT', line: 500 }),
      finding({ path: 'src/gone.ts', side: 'LEFT', line: 2 }),
      finding({ line: 41 }),
    ])
    expect(output.findings).toHaveLength(6)
  })

  it('keeps a finding with no path, and one with no recorded sources', () => {
    const { path: _path, ...placeless } = finding({ title: 'placeless' })
    const { output } = run([placeless, finding({ line: 12 })], [], 2)
    expect(output.findings.map((f) => f.title)).toEqual(['placeless', 't'])
    expect(output.sources).toEqual([[], []])
  })

  it('keeps a finding that confirms one the earlier review carried', () => {
    const { output } = run([finding({ path: 'src/other.ts' })], [[3]], 2)
    expect(output.findings).toHaveLength(1)
  })
})

describe('changedSince', () => {
  it('reads the diff from local git', async () => {
    const calls: string[][] = []
    const exec: Exec = async (_command, args) => {
      calls.push(args)
      return DIFF
    }
    const changed = await changedSince(exec, '/tree', 'a'.repeat(40), 'b'.repeat(40))
    expect(changed?.has('src/a.ts')).toBe(true)
    expect(calls[0]).toContain('-U0')
  })

  it('fetches the commit when the checkout lacks it', async () => {
    const calls: string[][] = []
    const exec: Exec = async (_command, args) => {
      calls.push(args)
      if (args.includes('diff') && calls.filter((c) => c.includes('diff')).length === 1) {
        throw new Error('bad object')
      }
      return args.includes('fetch') ? '' : DIFF
    }
    expect((await changedSince(exec, '/tree', 'a', 'b'))?.has('src/a.ts')).toBe(true)
    expect(calls.some((args) => args.includes('fetch'))).toBe(true)
  })

  it('gives nothing when git fails or the diff is empty', async () => {
    const failing: Exec = async () => {
      throw new Error('no')
    }
    expect(await changedSince(failing, '/tree', 'a', 'b')).toBeUndefined()
    expect(await changedSince(async () => '', '/tree', 'a', 'b')).toBeUndefined()
  })
})

describe('keepChangedCode', () => {
  const exec: Exec = async () => DIFF
  const at = { exec, tree: '/tree', sinceSha: 'a', headSha: 'b', pillarCount: 1 }
  const output = (findings: Finding[]) => ({ findings, sources: findings.map((_, i) => [i]) })

  it('returns a first review, or a run with no head, as it is', async () => {
    const out = output([finding({ path: 'src/other.ts' })])
    expect(await keepChangedCode(out, { ...at, sinceSha: null })).toBe(out)
    expect(await keepChangedCode(out, { ...at, headSha: undefined })).toBe(out)
  })

  it('reads the lines the pull request own diff changed after a rewrite, not sinceSha..head', async () => {
    const own = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -3 +3 @@',
    ].join('\n')
    const calls: string[][] = []
    const spy: Exec = async (_command, args) => {
      calls.push(args)
      return DIFF
    }
    const out = output([finding({ line: 11 }), finding({ line: 3 })])
    const kept = await keepChangedCode(out, { ...at, exec: spy, ownChange: own })
    expect(kept.findings.map((f) => f.line)).toEqual([3])
    expect(kept.unchangedSinceLastReview).toHaveLength(1)
    expect(calls).toEqual([])
  })

  it('keeps every finding when a rewrite left no own-change lines to read', async () => {
    const out = output([finding({ path: 'src/other.ts' })])
    expect(await keepChangedCode(out, { ...at, ownChange: '' })).toBe(out)
  })

  it('returns the output unfiltered when git cannot diff', async () => {
    const out = output([finding({ path: 'src/other.ts' })])
    expect(await keepChangedCode(out, { ...at, exec: async () => '' })).toBe(out)
  })

  it('records the dropped findings, and adds no field when none drop', async () => {
    const dropped = await keepChangedCode(output([finding({ path: 'src/other.ts' })]), at)
    expect(dropped.findings).toEqual([])
    expect(dropped.unchangedSinceLastReview).toHaveLength(1)
    const kept = await keepChangedCode(output([finding({ line: 12 })]), at)
    expect(kept.findings).toHaveLength(1)
    expect(kept).not.toHaveProperty('unchangedSinceLastReview')
  })
})
