import { describe, expect, it } from 'vitest'

import { runReviewVerifierBenchCli } from './verifier-cli.mts'
import { assertNoOverrideFindings } from './verifier-override.mts'
import type { VerifierBenchDeps } from './verifier-snapshot.mts'

const item = (id: string) => ({
  id,
  repo: 'acme/widgets',
  pr: 1,
  title: id,
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'negative',
  reason: '',
  expected: [],
})
const FINDING = { pillar: 'design', severity: 'high', title: 'T', body: 'B' }

function files(rulesDir?: string) {
  const store = new Map<string, string>([
    ['cases.json', JSON.stringify([item('n1'), item('n2')])],
    ['f/raw/design/n1.json', JSON.stringify({ findings: [FINDING] })],
    [
      'f/raw/design/n2.json',
      JSON.stringify({ findings: [FINDING], ...(rulesDir === undefined ? {} : { rulesDir }) }),
    ],
  ])
  return {
    store,
    deps: {
      readFile: (path: string) => store.get(path) as string,
      exists: (path: string) => store.has(path),
    },
  }
}

describe('assertNoOverrideFindings', () => {
  it('passes findings saved by a normal run, or not saved at all', () => {
    const { deps } = files()
    expect(() =>
      assertNoOverrideFindings([item('n1'), item('n2'), item('n3')] as never, 'f', deps),
    ).not.toThrow()
  })

  it('names the case whose findings came from a --rules-dir run', () => {
    const { deps } = files('/rules')
    expect(() => assertNoOverrideFindings([item('n1'), item('n2')] as never, 'f', deps)).toThrow(
      'cannot record findings from a --rules-dir run (n2)',
    )
  })
})

describe('bench-verifier --record with override findings', () => {
  it('refuses before any model call, with or without --score-only', async () => {
    const { deps, store } = files('/rules')
    const fail = async () => {
      throw new Error('no model call expected')
    }
    const all = {
      ...deps,
      exec: fail,
      writeFile: fail,
      log: () => {},
    } as unknown as VerifierBenchDeps
    const base = [
      '--cases',
      'cases.json',
      '--findings-from',
      'f',
      '--out',
      'o',
      '--record',
      'r.json',
    ]
    for (const extra of [['--prompts', 'refs'], ['--score-only']]) {
      await expect(runReviewVerifierBenchCli([...base, ...extra], all)).rejects.toThrow(
        'cannot record findings from a --rules-dir run (n2)',
      )
    }
    expect(store.has('r.json')).toBe(false)
  })
})
