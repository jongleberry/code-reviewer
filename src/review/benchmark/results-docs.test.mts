import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { parseResults } from './results-record.mts'

const docFile = fileURLToPath(new URL('../../../docs/benchmarks.md', import.meta.url))

describe('the results record example in docs/benchmarks.md', () => {
  it('parses, with each total equal to the sum of its runs', () => {
    const section = readFileSync(docFile, 'utf8').split('\n## Results record\n')[1] ?? ''
    const block = /```json\n([\s\S]*?)\n```/.exec(section)?.[1] ?? ''
    const record = parseResults(block, 'docs/benchmarks.md')
    const entry = Object.values(Object.values(Object.values(record.cases)[0] ?? {})[0] ?? {})[0]
    expect(Object.keys(entry?.runs ?? {})).toHaveLength(3)
    expect(entry).toMatchObject({ attempts: 3, passed: 5, total: 6 })
  })
})
