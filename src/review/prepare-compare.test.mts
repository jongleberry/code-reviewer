import { describe, expect, it, vi } from 'vitest'

import { comparisonReads } from './prepare-compare.mts'

function setup(run = vi.fn(async (_args: readonly string[]) => '')) {
  const git = vi.fn(async (_args: readonly string[]) => '')
  return {
    run,
    git,
    io: comparisonReads('o/r', run, git, new Set()),
  }
}

describe('comparisonReads', () => {
  it('parses compare results', async () => {
    const run = vi.fn(async (_args: readonly string[]) =>
      JSON.stringify({
        status: 'ahead',
        files: [{ filename: 'a.ts', additions: 2, deletions: 3 }, { filename: 'b.ts' }],
      }),
    )
    const { io } = setup(run)
    expect(await io.compare('x', 'y')).toEqual({
      status: 'ahead',
      paths: ['a.ts', 'b.ts'],
      lines: 5,
      sourceLines: 5,
    })
    expect(run).toHaveBeenCalledWith(['api', 'repos/o/r/compare/x...y'])
  })

  it('leaves generated files out of the compare line count', async () => {
    const run = vi.fn(async (_args: readonly string[]) =>
      JSON.stringify({
        status: 'ahead',
        files: [
          { filename: 'a.ts', additions: 2, deletions: 3 },
          { filename: 'pnpm-lock.yaml', additions: 900, deletions: 100 },
        ],
      }),
    )
    expect(await setup(run).io.compare('x', 'y')).toMatchObject({ lines: 5 })
  })

  it('counts only source lines apart from tests and docs in the compare', async () => {
    const run = vi.fn(async (_args: readonly string[]) =>
      JSON.stringify({
        status: 'ahead',
        files: [
          { filename: 'a.ts', additions: 1, deletions: 1 },
          { filename: 'a.test.ts', additions: 60, deletions: 0 },
          { filename: 'docs/a.md', additions: 30, deletions: 0 },
          { filename: 'skills/x/SKILL.md', additions: 3, deletions: 0 },
        ],
      }),
    )
    expect(await setup(run).io.compare('x', 'y')).toMatchObject({ lines: 95, sourceLines: 5 })
  })

  it('defaults missing compare fields', async () => {
    const { io } = setup(vi.fn(async (_args: readonly string[]) => '{}'))
    expect(await io.compare('x', 'y')).toEqual({
      status: 'missing',
      paths: [],
      lines: 0,
      sourceLines: 0,
    })
  })

  it('treats a failing or non-JSON compare as missing', async () => {
    const missing = { status: 'missing', paths: [], lines: 0, sourceLines: 0 }
    const failing = setup(
      vi.fn(async (_args: readonly string[]) => Promise.reject(new Error('404'))),
    )
    expect(await failing.io.compare('x', 'y')).toEqual(missing)
    const garbage = setup(vi.fn(async (_args: readonly string[]) => 'not json'))
    expect(await garbage.io.compare('x', 'y')).toEqual(missing)
  })

  it('requests the compare diff media type', async () => {
    const { io, run } = setup(vi.fn(async (_args: readonly string[]) => 'PATCH'))
    expect(await io.compareDiff('x', 'y')).toBe('PATCH')
    expect(run).toHaveBeenCalledWith([
      'api',
      'repos/o/r/compare/x...y',
      '-H',
      'Accept: application/vnd.github.diff',
    ])
  })

  it('computes the compare diff with local git in the checkout and never calls the API', async () => {
    const { io, run, git } = setup()
    git.mockImplementation(async (args) => (args.includes('diff') ? 'LOCAL' : 'abc\n'))
    expect(await io.compareDiff('x', 'y', '/tree')).toBe('LOCAL')
    // Fails if the tree is ignored and the API is asked first.
    expect(run).not.toHaveBeenCalled()
    expect(git).toHaveBeenCalledWith(['-C', '/tree', 'fetch', '--quiet', 'origin', 'x', 'y'])
    expect(git).toHaveBeenCalledWith(
      expect.arrayContaining(['-C', '/tree', 'diff', '--no-color', 'abc', 'y']),
    )
  })

  it('falls back to the API when local git cannot produce the compare diff', async () => {
    const { io, run, git } = setup(vi.fn(async (_args: readonly string[]) => 'API'))
    git.mockRejectedValue(new Error('no such commit'))
    // Fails if a local git failure propagates instead of reaching the API.
    expect(await io.compareDiff('x', 'y', '/tree')).toBe('API')
    expect(run).toHaveBeenCalledWith([
      'api',
      'repos/o/r/compare/x...y',
      '-H',
      'Accept: application/vnd.github.diff',
    ])
  })

  it('rejects the compare diff when there is no checkout and GitHub refuses', async () => {
    const { io } = setup(
      vi.fn(async (_args: readonly string[]) => Promise.reject(new Error('too large'))),
    )
    await expect(io.compareDiff('x', 'y')).rejects.toThrow('too large')
  })

  it('marks a compare at the 300 file cap as truncated', async () => {
    const files = Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}`, additions: 1 }))
    const run = vi.fn(async (_args: readonly string[]) =>
      JSON.stringify({ status: 'ahead', files }),
    )
    const { io } = setup(run)
    expect(await io.compare('x', 'y')).toMatchObject({ truncated: true, lines: 300 })
  })
})
