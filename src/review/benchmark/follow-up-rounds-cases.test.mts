import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseEvalCases } from './cases.mts'

const casesFile = fileURLToPath(new URL('../../../benchmarks/review/rounds.json', import.meta.url))
const bench = dirname(casesFile)
const cases = parseEvalCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown, bench)
const read = (path: string) => readFileSync(`${bench}/${path}`, 'utf8')
const planted = (id: string) => read(`planted-findings/raw/correctness/${id}.json`)

describe('benchmarks/review/rounds.json', () => {
  it('declares the original three cases with a roundsCheck and one planted finding each', () => {
    const [confirms, refutes, fullevidence] = cases
    expect([confirms, refutes, fullevidence].map((item) => [item?.id, item?.roundsCheck])).toEqual([
      ['followup-round-confirms', { asks: true, paths: ['src/invalidate.mts'], outcome: 'kept' }],
      ['followup-round-refutes', { asks: true, paths: ['src/invalidate.mts'], outcome: 'dropped' }],
      ['followup-round-fullevidence', { asks: false, outcome: 'kept' }],
    ])
    for (const item of [confirms, refutes, fullevidence]) {
      const { findings } = JSON.parse(planted(item?.id ?? '')) as {
        findings: Array<{ path: string }>
      }
      expect(findings).toHaveLength(1)
      expect(findings[0]?.path).toBe('src/cache.mts')
    }
  })

  it('gives the confirming and refuting cases one diff and one planted finding, apart from an untouched file', () => {
    expect(planted('followup-round-confirms')).toBe(planted('followup-round-refutes'))
    const files = ['src/cache.mts', 'src/flush.mts', 'src/invalidate.mts', 'src/subscribers.mts']
    for (const side of ['base', 'head']) {
      for (const file of files)
        expect(read(`fixtures/followup-round-refutes/${side}/${file}`)).toBe(
          read(`fixtures/followup-round-confirms/${side}/${file}`),
        )
    }
    const store = (name: string) => read(`fixtures/${name}/head/src/store.mts`)
    expect(store('followup-round-refutes')).toContain('entries.delete(key)')
    expect(store('followup-round-confirms')).not.toContain('onInvalidate')
    // The diff touches only src/cache.mts: the untouched files are the same in base and head.
    for (const name of ['followup-round-confirms', 'followup-round-refutes'])
      for (const file of ['store', 'flush', 'invalidate', 'subscribers', 'tags'])
        expect(read(`fixtures/${name}/base/src/${file}.mts`)).toBe(
          read(`fixtures/${name}/head/src/${file}.mts`),
        )
  })
})
