import { describe, expect, it } from 'vitest'

import type { Finding } from '../finding.mts'
import { keepChangedFiles } from './since-filter.mts'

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

describe('keepChangedFiles', () => {
  const run = (
    findings: Finding[],
    sources = findings.map((_, i) => [i]),
    count = findings.length,
    changed = ['src/a.ts'],
  ) => keepChangedFiles({ findings, sources }, new Set(changed), count)

  it('drops a new low or medium in a file that did not change, and its sources', () => {
    const output = run([
      finding({ path: 'src/other.ts' }),
      finding({ path: 'src/other.ts', severity: 'medium' }),
      finding({ title: 'kept' }),
    ])
    expect(output.findings.map((f) => f.title)).toEqual(['kept'])
    expect(output.sources).toEqual([[2]])
    expect(output.unchangedSinceLastReview).toHaveLength(2)
  })

  it('keeps one anywhere in a changed file, however far from the changed lines', () => {
    const output = run([finding({ line: 900 }), finding({ line: 1, severity: 'medium' })])
    expect(output.findings).toHaveLength(2)
    expect(output).not.toHaveProperty('unchangedSinceLastReview')
  })

  it('keeps a high or blocking finding in an unchanged file', () => {
    const output = run([
      finding({ path: 'src/other.ts', severity: 'high' }),
      finding({ path: 'src/other.ts', severity: 'blocking' }),
    ])
    expect(output.findings).toHaveLength(2)
  })

  it('keeps a finding with no path, and one with no recorded sources', () => {
    const { path: _path, ...placeless } = finding({ title: 'placeless' })
    const output = run([placeless, finding({})], [], 2)
    expect(output.findings.map((f) => f.title)).toEqual(['placeless', 't'])
    expect(output.sources).toEqual([[], []])
  })

  it('keeps one that confirms an earlier finding or credits another reviewer', () => {
    const other = finding({ path: 'src/other.ts' })
    expect(run([other], [[3]], 2).findings).toHaveLength(1)
    const credited = { ...other, raisedBy: { login: 'x', url: 'u' } } as unknown as Finding
    expect(run([credited]).findings).toHaveLength(1)
  })

  it('drops nothing when no changed file is known', () => {
    expect(
      run([finding({ path: 'src/other.ts' })], undefined, undefined, []).findings,
    ).toHaveLength(1)
  })
})
