import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { FILES_PER_SUBAGENT } from '../coverage.mts'
import {
  pillarReads,
  reviewedFiles,
  splitForCoverage,
  unreadSource,
  type ReviewedFile,
} from './coverage-files.mts'
import type { PillarResult } from './types.mts'

const out = fileURLToPath(new URL('./fixtures/coverage-pass', import.meta.url))
const tree = join(out, 'tree')

const pillar = (name: string, reads: string[] | undefined, harness = 'claude'): PillarResult => ({
  pillar: name as PillarResult['pillar'],
  model: 'sonnet',
  skills: [],
  ...(reads === undefined ? {} : { reads }),
  findings: [],
  usage: null,
  failedAttempts: [],
  ran: { harness, model: 'sonnet', waitedMs: 0 },
})

const options = { carried: [], generatedPaths: [], exists: () => true }

describe('reviewedFiles', () => {
  it('lists the files of the diff with their changed lines and the patch each was written to', () => {
    const files = reviewedFiles(out, null)
    expect(files.map((file) => file.path)).toEqual([
      ...Array.from({ length: 8 }, (_, at) => `src/s${at + 1}.py`),
      'tests/s1.py',
      'docs/guide.md',
    ])
    expect(files[2]).toEqual({
      path: 'src/s3.py',
      lines: 3,
      patch: join(out, 'diff', '0003.patch'),
    })
  })

  it('lists nothing when the run has no patch for the diff it reviews', () => {
    expect(reviewedFiles(out, 'abc123')).toEqual([])
  })
})

describe('reviewedFiles with a name Git quotes', () => {
  const quoted = fileURLToPath(new URL('./fixtures/coverage-quoted', import.meta.url))

  it('lists the real file name, and still numbers the patches in diff order', () => {
    expect(reviewedFiles(quoted, null)).toEqual([
      { path: 'src/café.py', lines: 1, patch: join(quoted, 'diff', '0001.patch') },
      { path: 'src/plain.py', lines: 1, patch: join(quoted, 'diff', '0002.patch') },
    ])
  })

  it('matches a read of the real file`s patch to it', () => {
    const files = reviewedFiles(quoted, null)
    const [entry] = pillarReads(
      [pillar('rules', [join(quoted, 'diff', '0001.patch')])],
      files,
      tree,
      quoted,
    )
    expect(entry?.patchesRead).toEqual(['src/café.py'])
  })
})

describe('pillarReads', () => {
  const files = reviewedFiles(out, null)

  it('counts only a read of a patch; a read of the file itself gives no credit', () => {
    const [entry] = pillarReads(
      [
        pillar('rules', [
          join(tree, 'src/s1.py'),
          'src/s2.py',
          join(out, 'diff', '0003.patch'),
          join(out, 'diff', 'INDEX.md'),
          '/elsewhere/src/s4.py',
        ]),
      ],
      files,
      tree,
      out,
    )
    expect(entry).toEqual({
      pillar: 'rules',
      harness: 'claude',
      recorded: true,
      patchesRead: ['src/s3.py', join(out, 'diff', 'INDEX.md')],
    })
  })

  it('has no patch read for an answered pillar with no recorded reads or harness', () => {
    const bare: PillarResult = { ...pillar('rules', undefined) }
    delete bare.ran
    expect(pillarReads([bare], files, tree, out)).toEqual([
      { pillar: 'rules', harness: null, recorded: false, patchesRead: [] },
    ])
  })

  it('keeps staged inputs inside the checkout separate from changed source paths', () => {
    const run = join(tree, '.review')
    const context = join(run, 'review-context.md')
    const entries = pillarReads([pillar('rules', [context], 'codex')], files, tree, run)
    expect(entries[0]?.patchesRead).toEqual([context])
    expect(unreadSource(files, entries, options)).toEqual(unreadSource(files, [], options))
  })

  it('credits a patch read, not a source read, when the checkout is also the run directory', () => {
    const context = join(tree, 'review-context.md')
    const entries = pillarReads(
      [pillar('rules', [context, 'src/s1.py', join(out, 'diff', '0002.patch')], 'codex')],
      files,
      tree,
      tree,
    )
    expect(entries[0]?.patchesRead).toEqual(['src/s2.py', context])
    const unread = unreadSource(files, entries, options).map((file) => file.path)
    expect(unread).not.toContain('src/s2.py')
    expect(unread).toContain('src/s1.py')
  })

  it('marks Codex as recording reads, like Claude', () => {
    const entries = pillarReads([pillar('rules', ['src/s1.py'], 'codex')], files, tree, out)
    expect(entries).toEqual([
      { pillar: 'rules', harness: 'codex', recorded: true, patchesRead: [] },
    ])
  })

  it('marks a harness that records no reads, and leaves out a pillar that never answered', () => {
    const failed = { ...pillar('design', undefined), error: 'boom' }
    const entries = pillarReads([pillar('rules', [], 'grok'), failed], files, tree, out)
    expect(entries).toEqual([
      { pillar: 'rules', harness: 'grok', recorded: false, patchesRead: [] },
    ])
  })
})

describe('unreadSource', () => {
  const files = reviewedFiles(out, null)
  const reads = [{ pillar: 'rules', harness: 'claude', recorded: true, patchesRead: ['src/s2.py'] }]

  it('lists changed source files whose patch nothing read, largest change first, without tests or docs', () => {
    const paths = unreadSource(files, reads, options).map((file) => file.path)
    expect(paths).toEqual([
      'src/s8.py',
      'src/s7.py',
      'src/s6.py',
      'src/s5.py',
      'src/s4.py',
      'src/s3.py',
      'src/s1.py',
    ])
  })

  it('orders files of equal size by path', () => {
    const same = ['src/b.py', 'src/a.py'].map((path) => ({ path, lines: 2, patch: `/p/${path}` }))
    expect(unreadSource(same, [], options).map((file) => file.path)).toEqual([
      'src/a.py',
      'src/b.py',
    ])
  })

  it('leaves out carried files, deleted files and generated files', () => {
    const paths = unreadSource(files, reads, {
      carried: ['src/s8.py'],
      generatedPaths: ['src/s7.py'],
      exists: (path) => path !== 'src/s6.py',
    }).map((file) => file.path)
    expect(paths).toEqual(['src/s5.py', 'src/s4.py', 'src/s3.py', 'src/s1.py'])
  })

  it('leaves out a carried file with a non-ASCII name, which carried paths spell raw', () => {
    const quoted = fileURLToPath(new URL('./fixtures/coverage-quoted', import.meta.url))
    const both = reviewedFiles(quoted, null)
    const carried = ['src/café.py']
    expect(unreadSource(both, [], options).map((file) => file.path)).toContain('src/café.py')
    expect(unreadSource(both, [], { ...options, carried }).map((file) => file.path)).toEqual([
      'src/plain.py',
    ])
  })

  it('lists nothing when the pillars read every source patch', () => {
    const patchesRead = files.map((file) => file.path)
    expect(
      unreadSource(files, [{ ...(reads[0] as object), patchesRead } as never], options),
    ).toEqual([])
  })
})

describe('splitForCoverage', () => {
  const unopened = (count: number): ReviewedFile[] =>
    Array.from({ length: count }, (_, at) => ({
      path: `src/f${at}.ts`,
      lines: count - at,
      patch: `/p/${at}`,
    }))

  it('starts as many subagents as the files need', () => {
    const { groups, leftOut } = splitForCoverage(unopened(FILES_PER_SUBAGENT + 1), 3)
    expect(groups.map((group) => group.length).toSorted((a, b) => a - b)).toEqual([3, 4])
    expect(leftOut).toEqual([])
  })

  it('caps the subagents and names the files the cap left out, smallest changes last', () => {
    const files = unopened(FILES_PER_SUBAGENT * 3 + 2)
    const { groups, leftOut } = splitForCoverage(files, 3)
    expect(groups.map((group) => group.length)).toEqual([6, 6, 6])
    expect(leftOut).toEqual(files.slice(FILES_PER_SUBAGENT * 3))
    expect(new Set(groups.flat()).size).toBe(FILES_PER_SUBAGENT * 3)
  })

  it('honors a smaller cap and balances the changed lines between subagents', () => {
    const { groups, leftOut } = splitForCoverage(unopened(14), 2)
    const lines = groups.map((group) => group.reduce((sum, file) => sum + file.lines, 0))
    expect(groups).toHaveLength(2)
    expect(Math.abs((lines[0] as number) - (lines[1] as number))).toBeLessThanOrEqual(14)
    expect(leftOut).toHaveLength(2)
  })

  it('starts nothing for no files', () => {
    expect(splitForCoverage([], 3)).toEqual({ groups: [], leftOut: [] })
  })
})
