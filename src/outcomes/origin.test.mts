import { describe, expect, it } from 'vitest'

import { parseBodyFindings } from '../review/body-findings.mts'
import type { Finding } from '../review/finding.mts'
import { renderBodyFinding } from '../review/render.mts'
import { originOf, readOrigins } from './origin.mts'

const files = (text: string | undefined) => (path: string) =>
  path === '/runs/1/verifier.json' ? text : undefined

const verifier = (findings: unknown[], sources: unknown[]) =>
  JSON.stringify({ findings, sources, dropped: [] })

const finding = (over: Partial<Finding>): Finding => ({
  pillar: 'correctness',
  severity: 'high',
  title: 'Title',
  body: 'Body.',
  ...over,
})

/** The title the outcomes sweep reads back from a finding posted in the review body. */
const postedInBody = (posted: Finding) =>
  (parseBodyFindings(renderBodyFinding(posted))[0] as { title: string }).title

describe('readOrigins', () => {
  it('marks a finding that confirms no input finding as the verifier’s own', () => {
    const origins = readOrigins(
      files(verifier([{ path: 'src/a.ts', title: 'Added' }, { title: 'Kept' }], [[], [0, 2]])),
      '/runs/1',
    )
    expect(originOf(origins, { title: 'Added' })).toBe('verifier')
    expect(originOf(origins, { title: 'Kept' })).toBe('pillar')
    expect(originOf(origins, { title: 'Other' })).toBeNull()
  })

  it('matches a body finding as posting renders it: backticks gone, an unsplit location kept', () => {
    const quoted = finding({ title: 'Guard `user` input', path: 'src/a.ts', line: 3 })
    const bare = finding({ title: 'Wrong year', path: 'LICENSE' })
    const origins = readOrigins(files(verifier([quoted, bare], [[], []])), '/runs/1')
    expect(postedInBody(quoted)).toBe('Guard user input')
    expect(originOf(origins, { title: postedInBody(quoted) })).toBe('verifier')
    expect(postedInBody(bare)).toBe('Wrong year (LICENSE)')
    expect(originOf(origins, { title: postedInBody(bare) })).toBe('verifier')
  })

  it('gives no origin where two findings share a title and disagree', () => {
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
    expect(originOf(readOrigins(read, runDir), { title: 'A' })).toBeNull()
  })

  it('skips an entry without a title or a sources list', () => {
    const origins = readOrigins(
      files(verifier([null, { title: 7 }, { title: 'A' }], [[], [], 'x'])),
      '/runs/1',
    )
    expect(origins.size).toBe(0)
  })
})
