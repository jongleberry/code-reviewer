import { describe, expect, it } from 'vitest'

import { originOf, readOrigins } from './origin.mts'

const files = (text: string | undefined) => (path: string) =>
  path === '/runs/1/verifier.json' ? text : undefined

const verifier = (findings: unknown[], sources: unknown[]) =>
  JSON.stringify({ findings, sources, dropped: [] })

describe('readOrigins', () => {
  it('marks a finding that confirms no input finding as the verifier’s own', () => {
    const origins = readOrigins(
      files(
        verifier(
          [
            { path: 'src/a.ts', title: 'Added' },
            { path: 'src/a.ts', title: 'Kept' },
            { title: 'No path' },
          ],
          [[], [0, 2], []],
        ),
      ),
      '/runs/1',
    )
    expect(originOf(origins, { path: 'src/a.ts', title: 'Added' })).toBe('verifier')
    expect(originOf(origins, { path: 'src/a.ts', title: 'Kept' })).toBe('pillar')
    expect(originOf(origins, { path: null, title: 'No path' })).toBe('verifier')
    expect(originOf(origins, { path: 'src/b.ts', title: 'Added' })).toBeNull()
  })

  it('gives no origin where two findings share a path and title and disagree', () => {
    const same = { path: 'src/a.ts', title: 'Twice' }
    const agree = readOrigins(files(verifier([same, same], [[1], [2]])), '/runs/1')
    expect(originOf(agree, same)).toBe('pillar')
    const disagree = readOrigins(files(verifier([same, same], [[1], []])), '/runs/1')
    expect(originOf(disagree, same)).toBeNull()
  })

  it.each([
    ['no run directory', files(verifier([{ title: 'A' }], [[]])), null],
    ['no file', files(undefined), '/runs/1'],
    ['a malformed file', files('{'), '/runs/1'],
    ['no sources', files(JSON.stringify({ findings: [{ title: 'A' }] })), '/runs/1'],
  ])('has none with %s', (_name, read, runDir) => {
    expect(originOf(readOrigins(read, runDir), { path: null, title: 'A' })).toBeNull()
  })

  it('skips an entry without a title or a sources list', () => {
    const origins = readOrigins(
      files(verifier([null, { title: 7 }, { title: 'A' }], [[], [], 'x'])),
      '/runs/1',
    )
    expect(origins.size).toBe(0)
  })
})
