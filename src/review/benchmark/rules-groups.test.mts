import { describe, expect, it } from 'vitest'

import { StepFailure } from '../../harness/runner.mts'
import type { PillarOutput } from '../run/pillar-output.mts'
import { planRulesGroups, runRulesGroups, splitSkills } from './rules-groups.mts'
import type { Usage } from './usage.mts'

const usage = (costUsd: number): Usage => ({
  costUsd,
  turns: 1,
  durationMs: 1,
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheCreationTokens: 0,
  byModel: {},
})
const output = (name: string, costUsd: number): PillarOutput => ({
  findings: [],
  friction: [],
  skills: [name],
  reads: [],
  searches: [],
  usage: usage(costUsd),
})
const CHOSEN = ['p:a', 'p:b', 'q:c']

describe('splitSkills', () => {
  it('runs every skill and then none for source', () => {
    expect(splitSkills('source', CHOSEN)).toEqual([CHOSEN, []])
  })
  it('groups by plugin in order of first appearance', () => {
    expect(splitSkills('plugin', CHOSEN)).toEqual([['p:a', 'p:b'], ['q:c']])
  })
  it('runs one skill per group for skill', () => {
    expect(splitSkills('skill', CHOSEN)).toEqual([['p:a'], ['p:b'], ['q:c']])
  })
  it.each(['source', 'plugin', 'skill'] as const)('is one run for one skill in %s', (mode) => {
    expect(splitSkills(mode, ['p:a'])).toEqual([['p:a']])
    expect(splitSkills(mode, [])).toEqual([[]])
  })
})

describe('planRulesGroups', () => {
  const deps = { exec: async () => '', log: () => {} }
  const where = { cwd: '/x', label: 'c', settings: undefined }
  it('plans haiku with no call for fewer than two skills', async () => {
    expect(await planRulesGroups('haiku', ['p:a'], where, deps)).toEqual({
      groups: [['p:a']],
      usage: null,
    })
  })
  it('splits the other modes without a call', async () => {
    expect((await planRulesGroups('skill', CHOSEN, where, deps)).groups).toHaveLength(3)
  })
})

describe('runRulesGroups', () => {
  it('runs each group with its skills and charges the grouping call', async () => {
    const seen: string[][] = []
    const merged = await runRulesGroups([['p:a'], ['q:c']], usage(0.5), async (selected) => {
      seen.push(selected)
      return output(selected.join(), 1)
    })
    expect(seen).toEqual([['p:a'], ['q:c']])
    expect(merged.skills).toEqual(['p:a', 'q:c'])
    expect(merged.usage.costUsd).toBe(2.5)
  })

  it('leaves usage alone when nothing was spent on grouping', async () => {
    const merged = await runRulesGroups([['p:a']], null, async () => output('x', 1))
    expect(merged.usage.costUsd).toBe(1)
  })

  it('charges a failed case for the grouping call and its finished groups', async () => {
    const run = async (selected: string[]) => {
      if (selected[0] === 'q:c') throw new StepFailure('boom', usage(2), undefined as never, null)
      return output('x', 1)
    }
    const error = await runRulesGroups([['p:a'], ['q:c']], usage(0.5), run).catch(
      (caught: StepFailure) => caught,
    )
    expect(error).toBeInstanceOf(StepFailure)
    expect((error as StepFailure).message).toBe('boom')
    expect((error as StepFailure).usage?.costUsd).toBe(3.5)
  })

  it('passes a failure through when nothing was spent on grouping', async () => {
    const failure = new Error('plain')
    await expect(
      runRulesGroups([['p:a']], null, async () => {
        throw failure
      }),
    ).rejects.toBe(failure)
  })

  it('records a failure that names no harness', async () => {
    const error = await runRulesGroups([['p:a']], usage(1), async () => {
      throw new Error('plain')
    }).catch((caught: StepFailure) => caught)
    expect((error as StepFailure).ran).toEqual({ harness: 'none', model: 'none', waitedMs: 0 })
  })
})
