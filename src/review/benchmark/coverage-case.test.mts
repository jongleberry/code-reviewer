import { describe, expect, it } from 'vitest'

import { coverageFilesFor, parseCoverageFiles } from './coverage-case.mts'
import type { EvalCase } from './cases.mts'

const DIFF = [
  'diff --git a/src/a.mts b/src/a.mts',
  '--- a/src/a.mts',
  '+++ b/src/a.mts',
  '@@ -1 +1,2 @@',
  ' keep',
  '+added',
  'diff --git "a/src/caf\\303\\251.mts" "b/src/caf\\303\\251.mts"',
  '--- "a/src/caf\\303\\251.mts"',
  '+++ "b/src/caf\\303\\251.mts"',
  '@@ -1,2 +1 @@',
  '-gone',
  '-gone too',
  '+new',
].join('\n')

const item = (coverageFiles: string[] | undefined) =>
  ({ id: 'c1', coverageFiles }) as unknown as EvalCase

describe('parseCoverageFiles', () => {
  it('is absent when the case declares none', () => {
    expect(parseCoverageFiles(undefined, 'cases[0]')).toBeUndefined()
  })

  it('returns a list of distinct paths', () => {
    expect(parseCoverageFiles(['src/a.mts', 'src/b.mts'], 'cases[0]')).toEqual([
      'src/a.mts',
      'src/b.mts',
    ])
  })

  it.each([
    ['a string', 'src/a.mts'],
    ['an empty list', []],
    ['a non-string entry', ['src/a.mts', 3]],
    ['an empty path', ['']],
    ['a repeated path', ['src/a.mts', 'src/a.mts']],
    ['more files than a subagent is given', ['a', 'b', 'c', 'd', 'e', 'f', 'g']],
  ])('rejects %s', (_name, value) => {
    expect(() => parseCoverageFiles(value, 'cases[0]')).toThrow(
      'cases[0]: coverageFiles must be a non-empty list of at most 6 distinct file paths',
    )
  })
})

describe('coverageFilesFor', () => {
  it('gives each path its changed lines and the snapshot patch file the live step would read', () => {
    expect(coverageFilesFor(item(['src/café.mts', 'src/a.mts']), DIFF)).toEqual([
      { path: 'src/café.mts', lines: 3, patch: '.review/diff/0002.patch' },
      { path: 'src/a.mts', lines: 1, patch: '.review/diff/0001.patch' },
    ])
  })

  it('stops a path the diff does not change before any model call', () => {
    expect(() => coverageFilesFor(item(['src/missing.mts']), DIFF)).toThrow(
      'c1: coverageFiles names src/missing.mts, which the diff does not change',
    )
  })

  it('has no files for a case that declares none', () => {
    expect(coverageFilesFor(item(undefined), DIFF)).toEqual([])
  })
})
