import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

import { parseEvalCases } from './benchmark/cases.mts'

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const prose = (path: string): string => read(path).replace(/\s+/gu, ' ')

it('tells the correctness pillar and the verifier to apply the contract section', () => {
  expect(read('skills/review/references/pillars/_contract.md')).toContain('\n## Weakened tests\n')
  for (const file of ['pillars/correctness.md', 'verifier.md']) {
    expect(prose(`skills/review/references/${file}`)).toContain('"Weakened tests" section')
  }
})

it('tells a person about a weakened test without holding the review', () => {
  const verifier = prose('skills/review/references/verifier.md')
  expect(verifier).toContain(
    'Typically `notify`: `architecture`, `design`, `trade-off`, `safeguard-weakened`',
  )
  expect(verifier).toContain('it never keeps the review from posting')
})

it('gives every weakened-test case a planted finding, so the verifier runs it', () => {
  const cases = parseEvalCases(JSON.parse(read('benchmarks/review/weakened-tests.json')))
  expect(cases.length).toBeGreaterThan(0)
  for (const { id } of cases) {
    const planted = `benchmarks/review/planted-findings/raw/correctness/${id}.json`
    expect(existsSync(new URL(`../../${planted}`, import.meta.url)), planted).toBe(true)
  }
})
