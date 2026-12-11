import { describe, expect, it } from 'vitest'

import type { Finding } from '../finding.mts'
import type { Flag } from '../flag.mts'
import type { KeptLearning } from './learnings-read.mts'
import { keepBlockingAgainstLearnings, learningsLines } from './learnings-verify.mts'

const LEARNING: KeptLearning = {
  id: 'L1',
  title: 'The cache is rebuilt on start',
  description: 'd',
  paths: ['/src/cache.ts'],
  branch: null,
  markdown: 'Line one.\n```\nfenced\n```',
  why: 'the change edits the cache',
}

const finding = (severity: Finding['severity'], body = 'Body.'): Finding => ({
  pillar: 'correctness',
  severity,
  title: `${severity} finding`,
  body,
  path: 'src/cache.ts',
  line: 4,
})

const output = (
  findings: Finding[],
  sources: number[][],
  dropped: [number, string][] = [],
): { findings: Finding[]; sources: number[][]; dropped: Map<number, string>; flags?: Flag[] } => ({
  findings,
  sources,
  dropped: new Map(dropped),
})

describe('learningsLines', () => {
  it('adds nothing without learnings, so the verifier prompt is unchanged', () => {
    expect(learningsLines(undefined)).toEqual([])
    expect(learningsLines([])).toEqual([])
  })

  it('lists each learning as one JSON line, so its text cannot close the block', () => {
    const lines = learningsLines([LEARNING])
    expect(lines[0]).toBe('## Learnings')
    expect(lines[1]).toContain('A learning alone never drops or lowers a `blocking` finding')
    expect(lines.slice(2)).toEqual([
      '```json',
      JSON.stringify({
        id: 'L1',
        title: LEARNING.title,
        why: LEARNING.why,
        text: LEARNING.markdown,
      }),
      '```',
    ])
  })
})

describe('keepBlockingAgainstLearnings', () => {
  const input = [finding('blocking'), finding('medium')]

  it('restores a blocking finding dropped citing a learning, and flags it for a person', () => {
    const judged = output(
      [],
      [],
      [
        [0, 'Not a problem: learning:L1 says the cache is rebuilt.'],
        [1, 'learning:L1 covers it.'],
      ],
    )
    const kept = keepBlockingAgainstLearnings(judged, input, [LEARNING])
    expect(kept.findings).toEqual([input[0]])
    expect(kept.sources).toEqual([[0]])
    expect([...kept.dropped.keys()]).toEqual([1])
    expect(kept.flags).toEqual([
      expect.objectContaining({
        kind: 'learning-dispute',
        action: 'notify',
        where: 'src/cache.ts:4',
      }),
    ])
  })

  it('says where the finding is as far as it is known', () => {
    const { path: _path, ...nowhere } = finding('blocking')
    const { line: _line, ...noLine } = finding('blocking')
    const dropped = output(
      [],
      [],
      [
        [0, 'learning:L1'],
        [1, 'learning:L1'],
      ],
    )
    const kept = keepBlockingAgainstLearnings(dropped, [nowhere, noLine], [LEARNING])
    expect(kept.flags?.map((flag) => flag.where)).toEqual([undefined, 'src/cache.ts'])
  })

  it('puts a blocking finding lowered citing a learning back at blocking', () => {
    const lowered = { ...finding('high', 'Probably fine, see learning:L1.') }
    const kept = keepBlockingAgainstLearnings(output([lowered], [[0]]), input, [LEARNING])
    expect(kept.findings[0]?.severity).toBe('blocking')
    expect(kept.flags).toHaveLength(1)
  })

  it.each([
    ['no learnings were kept', [], output([], [], [[0, 'learning:L1']])],
    ['the reason cites no learning', [LEARNING], output([], [], [[0, 'Not reachable.']])],
    ['the cited id was not offered', [LEARNING], output([], [], [[0, 'learning:L9']])],
    [
      'the lowered finding came from no blocking one',
      [LEARNING],
      output([finding('low', 'learning:L1')], [[1]]),
    ],
  ])('changes nothing when %s', (_name, learnings, judged) => {
    expect(keepBlockingAgainstLearnings(judged, input, learnings)).toBe(judged)
  })
})
