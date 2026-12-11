import { describe, expect, it } from 'vitest'

import type { Finding } from '../finding.mts'
import type { Flag } from '../flag.mts'
import type { KeptLearning } from './learnings-read.mts'
import { keepBlockingAgainstLearnings, learningsLines, withLearnings } from './learnings-verify.mts'

const LEARNING: KeptLearning = {
  id: 'L1',
  title: 'The cache is rebuilt on start',
  description: 'd',
  paths: ['/src/cache.ts'],
  branch: null,
  markdown: 'Line one.\n```\nfenced\n```',
  why: 'the change edits the cache',
}

const finding = (severity: Finding['severity']): Finding => ({
  pillar: 'correctness',
  severity,
  title: `${severity} finding`,
  body: 'Body.',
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

const uses = (...entries: Array<[string, unknown]>) => ({
  learningUses: entries.map(([id, inputs]) => ({ id, inputs })),
})

describe('learningsLines', () => {
  it('adds nothing without learnings, so the verifier prompt is unchanged', () => {
    expect(learningsLines(undefined)).toEqual([])
    expect(learningsLines([])).toEqual([])
  })

  it('lists each learning as one JSON line, so its text cannot close the block', () => {
    const lines = learningsLines([LEARNING])
    expect(lines[0]).toBe('## Learnings')
    expect(lines[1]).toContain(
      'A learning alone never drops, lowers or marks pre-existing a `blocking` finding',
    )
    expect(lines[1]).toContain('list it in `learningUses`')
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

describe('withLearnings', () => {
  const schema = { type: 'object', properties: { summary: { type: 'string' } } }

  it('returns the same schema without learnings', () => {
    expect(withLearnings(schema, undefined)).toBe(schema)
    expect(withLearnings(schema, [])).toBe(schema)
  })

  it('adds learningUses when learnings were kept', () => {
    expect(withLearnings(schema, [LEARNING]).properties).toEqual({
      summary: { type: 'string' },
      learningUses: expect.objectContaining({ type: 'array' }),
    })
  })
})

describe('keepBlockingAgainstLearnings', () => {
  const input = [finding('blocking'), finding('medium')]

  it('restores a blocking finding dropped because of a learning, and flags it for a person', () => {
    const judged = output([], [], [[1, 'Covered.']])
    const kept = keepBlockingAgainstLearnings(judged, uses(['L1', [0, 1]]), input, [LEARNING])
    expect(kept.findings).toEqual([input[0]])
    expect(kept.sources).toEqual([[0]])
    expect([...kept.dropped.keys()]).toEqual([1])
    expect(kept.flags).toEqual([
      expect.objectContaining({
        kind: 'learning-dispute',
        action: 'notify',
        where: 'src/cache.ts:4',
        concern: expect.stringContaining('learning L1'),
      }),
    ])
  })

  it('puts a blocking finding lowered because of a learning back at blocking', () => {
    const lowered = { ...finding('high') }
    const kept = keepBlockingAgainstLearnings(output([lowered], [[0]]), uses(['L1', [0]]), input, [
      LEARNING,
    ])
    expect(kept.findings[0]?.severity).toBe('blocking')
    expect(kept.flags).toHaveLength(1)
  })

  it('takes back a pre-existing mark a learning put on a blocking finding, at either severity', () => {
    for (const severity of ['blocking', 'high'] as const) {
      const old: Finding = { ...finding(severity), preExisting: true }
      const kept = keepBlockingAgainstLearnings(output([old], [[0]]), uses(['L1', [0]]), input, [
        LEARNING,
      ])
      expect(kept.findings[0]).toEqual({ ...old, severity: 'blocking', preExisting: undefined })
      expect(kept.flags?.[0]?.concern).toContain('marked pre-existing')
    }
  })

  it('takes back the mark when any merged blocking input was current, whatever its order', () => {
    const old: Finding = { ...finding('blocking'), preExisting: true }
    const merged = [old, finding('blocking')]
    const judged = output([old], [[0, 1]])
    const kept = keepBlockingAgainstLearnings(judged, uses(['L1', [0, 1]]), merged, [LEARNING])
    expect(kept.findings[0]?.preExisting).toBeUndefined()
    expect(kept.flags).toHaveLength(1)
  })

  it('leaves a blocking finding pre-existing when the pillar already said so', () => {
    const old: Finding = { ...finding('blocking'), preExisting: true }
    const judged = output([old], [[0]])
    expect(keepBlockingAgainstLearnings(judged, uses(['L1', [0]]), [old], [LEARNING])).toBe(judged)
  })

  it('says where the finding is as far as it is known', () => {
    const { path: _path, ...nowhere } = finding('blocking')
    const { line: _line, ...noLine } = finding('blocking')
    const kept = keepBlockingAgainstLearnings(
      output([], []),
      uses(['L1', [0, 1]]),
      [nowhere, noLine],
      [LEARNING],
    )
    expect(kept.flags?.map((flag) => flag.where)).toEqual([undefined, 'src/cache.ts'])
  })

  it.each([
    ['no learnings were kept', [], output([], []), uses(['L1', [0]])],
    ['the verifier named no learning', [LEARNING], output([], []), {}],
    ['it named a learning it was not given', [LEARNING], output([], []), uses(['L9', [0]])],
    ['the inputs are not a list', [LEARNING], output([], []), uses(['L1', 0])],
    ['an input is not an index', [LEARNING], output([], []), uses(['L1', ['0', 9]])],
    [
      'the moved finding is kept at blocking',
      [LEARNING],
      output([finding('blocking')], [[0]]),
      uses(['L1', [0]]),
    ],
    [
      'the moved finding was not blocking',
      [LEARNING],
      output([finding('low')], [[1]]),
      uses(['L1', [1]]),
    ],
  ])('changes nothing when %s', (_name, learnings, judged, structured) => {
    expect(keepBlockingAgainstLearnings(judged, structured, input, learnings)).toBe(judged)
  })

  it('reads no uses from an answer with nothing structured', () => {
    const judged = output([], [])
    expect(keepBlockingAgainstLearnings(judged, undefined, input, [LEARNING])).toBe(judged)
    expect(keepBlockingAgainstLearnings(judged, { learningUses: [null] }, input, [LEARNING])).toBe(
      judged,
    )
  })
})
