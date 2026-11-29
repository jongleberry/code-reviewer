import { describe, expect, it } from 'vitest'

import type { Exec } from '../benchmark/exec.mts'
import type { Finding } from '../finding.mts'
import { changedSince, dropUnchanged, parseChangedLines } from './since-filter.mts'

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
    expect(changed.has('src/gone.ts')).toBe(false)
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
    ])
    expect(output.findings.map((f) => f.title)).toEqual(['kept'])
    expect(output.sources).toEqual([[2]])
    expect(dropped).toHaveLength(2)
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
      finding({ line: 41 }),
    ])
    expect(output.findings).toHaveLength(5)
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
