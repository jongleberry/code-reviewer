import { describe, expect, it } from 'vitest'

import type { DiffRange } from './diff-ranges.mts'
import { mergeRanges } from './range-merge.mts'
import type { PillarResult } from './types.mts'

const range = (number: number): DiffRange => ({
  number,
  count: 2,
  dir: `/run/ranges/${number}`,
  files: 1,
  changed: 2,
  label: `range ${number} of 2`,
  unread: [],
})
const run = (extra: Partial<PillarResult> = {}): PillarResult => ({
  pillar: 'rules',
  model: 'm',
  skills: [],
  searches: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ...extra,
})

describe('mergeRanges', () => {
  it('names the range on a cut or timed out call, and leaves other friction as it was', () => {
    const merged = mergeRanges(
      [
        run({ cutInput: ['cat was cut'], friction: [{ kind: 'tool-denied', what: 'no node' }] }),
        run({ timedOut: ['timed out'] }),
      ],
      [range(1), range(2)],
    )
    expect(merged.cutInput).toEqual(['range 1 of 2: cat was cut'])
    expect(merged.timedOut).toEqual(['range 2 of 2: timed out'])
    expect(merged.friction).toEqual([{ kind: 'tool-denied', what: 'no node' }])
    expect(merged).not.toHaveProperty('noAnswer')
    expect(merged).not.toHaveProperty('ran')
  })

  it('keeps the fallback of one range beside another that needed none', () => {
    const ran = { harness: 'claude', model: 'b', waitedMs: 0 } as const
    const skipped = [
      { harness: 'codex', model: 'a', why: 'limit', failure: 'usage_limit' as const },
    ]
    const merged = mergeRanges(
      [run({ ran }), run({ ran: { ...ran, skipped } as NonNullable<PillarResult['ran']> })],
      [range(1), range(2)],
    )
    expect(merged.ran?.skipped).toEqual(skipped)
  })
})
