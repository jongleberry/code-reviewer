import { afterEach, describe, expect, it, vi } from 'vitest'

import { scoreAll } from './score-all.mts'
import type { BenchDeps } from './cli.mts'

const CASE = {
  id: 'p1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'p1',
  baseSha: 'a'.repeat(40),
  headSha: 'b'.repeat(40),
  kind: 'negative',
  reason: '',
  expected: [],
}

function deps(saved: Record<string, object>) {
  const files = new Map(Object.entries(saved).map(([path, raw]) => [path, JSON.stringify(raw)]))
  return {
    readFile: (path: string) => files.get(path) as string,
    writeFile: (path: string, text: string) => void files.set(path, text),
    exists: (path: string) => files.has(path),
  } as unknown as BenchDeps
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('scoreAll rules sources across pillars', () => {
  it('refuses saved results where one pillar used an override and another did not', () => {
    const d = deps({
      'out/raw/rules/p1.json': { findings: [], rulesDir: '/rules' },
      'out/raw/history/p1.json': { findings: [] },
    })
    expect(() =>
      scoreAll([CASE] as never, ['rules', 'history'], { out: 'out' } as never, d),
    ).toThrow('hold results from different rule sources (/rules, installed plugins)')
  })

  it('scores pillars that share one override', () => {
    const d = deps({
      'out/raw/rules/p1.json': { findings: [], rulesDir: '/rules' },
      'out/raw/history/p1.json': { findings: [], rulesDir: '/rules' },
    })
    expect(scoreAll([CASE] as never, ['rules', 'history'], { out: 'out' } as never, d)).toContain(
      'Rules override',
    )
  })
})
