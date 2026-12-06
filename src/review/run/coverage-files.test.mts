import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { FILES_PER_SUBAGENT } from '../coverage.mts'
import {
  pillarReads,
  reviewedFiles,
  splitForCoverage,
  unopenedSource,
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
      ...Array.from({ length: 8 }, (_, at) => `src/s${at + 1}.ts`),
      'tests/s1.ts',
      'docs/guide.md',
    ])
    expect(files[2]).toEqual({
      path: 'src/s3.ts',
      lines: 3,
      patch: join(out, 'diff', '0003.patch'),
    })
  })

  it('lists nothing when the run has no patch for the diff it reviews', () => {
    expect(reviewedFiles(out, 'abc123')).toEqual([])
  })
})

describe('pillarReads', () => {
  const files = reviewedFiles(out, null)

  it('counts a file read by absolute or relative path, and a patch read, as opened', () => {
    const [entry] = pillarReads(
      [
        pillar('rules', [
          join(tree, 'src/s1.ts'),
          'src/s2.ts',
          join(out, 'diff', '0003.patch'),
          join(out, 'diff', 'INDEX.md'),
          '/elsewhere/src/s4.ts',
        ]),
      ],
      files,
      tree,
    )
    expect(entry).toEqual({
      pillar: 'rules',
      harness: 'claude',
      recorded: true,
      opened: ['src/s1.ts', 'src/s2.ts', 'src/s3.ts'],
    })
  })

  it('marks a harness that records no reads, and leaves out a pillar that never answered', () => {
    const failed = { ...pillar('design', undefined), error: 'boom' }
    const entries = pillarReads([pillar('rules', [], 'codex'), failed], files, tree)
    expect(entries).toEqual([{ pillar: 'rules', harness: 'codex', recorded: false, opened: [] }])
  })
})

describe('unopenedSource', () => {
  const files = reviewedFiles(out, null)
  const reads = [{ pillar: 'rules', harness: 'claude', recorded: true, opened: ['src/s2.ts'] }]

  it('lists changed source files nothing opened, largest change first, without tests or docs', () => {
    const paths = unopenedSource(files, reads, options).map((file) => file.path)
    expect(paths).toEqual([
      'src/s8.ts',
      'src/s7.ts',
      'src/s6.ts',
      'src/s5.ts',
      'src/s4.ts',
      'src/s3.ts',
      'src/s1.ts',
    ])
  })

  it('leaves out carried files, deleted files and generated files', () => {
    const paths = unopenedSource(files, reads, {
      carried: ['src/s8.ts'],
      generatedPaths: ['src/s7.ts'],
      exists: (path) => path !== 'src/s6.ts',
    }).map((file) => file.path)
    expect(paths).toEqual(['src/s5.ts', 'src/s4.ts', 'src/s3.ts', 'src/s1.ts'])
  })

  it('lists nothing when the pillars opened every source file', () => {
    const opened = files.map((file) => file.path)
    expect(unopenedSource(files, [{ ...(reads[0] as object), opened } as never], options)).toEqual(
      [],
    )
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
