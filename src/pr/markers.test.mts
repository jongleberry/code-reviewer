import { describe, expect, it } from 'vitest'

import { findingMarker, readFindingMarkers, readReviewMarker, reviewMarker } from './markers.mts'

const SHA = 'a'.repeat(40)
const BASE = 'b'.repeat(40)

describe('reviewMarker', () => {
  it('reads back what was written, and cannot be ended early by a value', () => {
    const data = { note: 'a --> b --!> c ---- <!-- d', nested: { n: 1 } }
    const marker = reviewMarker('my-review', { sha: SHA, baseSha: BASE, verdict: 'ok', data })
    expect(marker.indexOf('>')).toBe(marker.length - 1)
    expect(marker.slice(4, -3)).not.toContain('--')
    expect(readReviewMarker('my-review', `${marker}\n\nText`)).toEqual({
      sha: SHA,
      baseSha: BASE,
      verdict: 'ok',
      data,
    })
  })

  it('counts only the named system, and only at the start of the body', () => {
    const marker = reviewMarker('my-review', { sha: SHA })
    expect(readReviewMarker('other', marker)).toBeUndefined()
    expect(readReviewMarker('my-review', `> quoted\n\n${marker}`)).toBeUndefined()
    expect(readReviewMarker('my-review', `\n${marker}`)).toEqual({
      sha: SHA,
      baseSha: null,
      verdict: null,
      data: null,
    })
  })

  it.each(['{', '[]', '{"sha":"main"}', '{}'])('ignores a marker holding %s', (json) => {
    expect(readReviewMarker('my-review', `<!-- my-review:review ${json} -->`)).toBeUndefined()
  })

  it('drops a base that is not a SHA, which would reach git', () => {
    const body = `<!-- my-review:review {"sha":"${SHA}","baseSha":"--output=x"} -->`
    expect(readReviewMarker('my-review', body)?.baseSha).toBeNull()
  })

  it.each(['x', 'Mine', 'a b', 'a.*'])('refuses the name %j', (name) => {
    expect(() => reviewMarker(name, { sha: SHA })).toThrow('A marker name is')
  })
})

describe('findingMarker', () => {
  it('reads each marked finding with the text up to the next one', () => {
    const body = [
      'Summary',
      findingMarker('mine', { title: 'One', severity: 'high', path: 'a.mts', line: 3 }),
      'First text',
      '<!-- mine:finding {broken -->',
      findingMarker('mine', { data: { rule: 'x' } }),
      'Second text',
    ].join('\n')
    expect(readFindingMarkers('mine', body)).toEqual([
      {
        title: 'One',
        severity: 'high',
        path: 'a.mts',
        line: 3,
        data: null,
        body: 'First text',
      },
      {
        title: null,
        severity: null,
        path: null,
        line: null,
        data: { rule: 'x' },
        body: 'Second text',
      },
    ])
  })
})
