import { describe, expect, it } from 'vitest'

import { groupingPrompt, haikuGroups, validGroups } from './rules-groups-haiku.mts'

const SKILLS = ['a:x', 'b:y', 'b:z']

describe('validGroups', () => {
  it('accepts an exact partition of at most 3 groups', () => {
    expect(validGroups([['a:x', 'b:y'], ['b:z']], SKILLS)).toEqual([['a:x', 'b:y'], ['b:z']])
    expect(validGroups([['a:x'], ['b:y'], ['b:z']], SKILLS)).toHaveLength(3)
  })

  it.each([
    ['not a list', 'x'],
    ['no groups', []],
    ['too many groups', [['a:x'], ['b:y'], ['b:z'], []]],
    ['an empty group', [['a:x', 'b:y', 'b:z'], []]],
    ['a group that is not a list', ['a:x', 'b:y', 'b:z']],
    ['a missing skill', [['a:x'], ['b:y']]],
    ['an invented skill', [['a:x', 'b:y'], ['b:q']]],
    ['a repeated skill', [['a:x', 'b:y'], ['b:y']]],
  ])('refuses %s', (_name, answer) => {
    expect(validGroups(answer, SKILLS)).toBeUndefined()
  })
})

describe('haikuGroups', () => {
  const where = { cwd: '/x', label: 'case1', settings: undefined }
  const run = (structured: unknown, fail = false, settings = true) => {
    const logs: string[] = []
    const deps = {
      exec: async () => {
        if (fail) throw new Error('down')
        return JSON.stringify({ structured_output: structured, total_cost_usd: 0.002 })
      },
      log: (line: string) => void logs.push(line),
    }
    return {
      logs,
      result: haikuGroups(SKILLS, settings ? { ...where, settings: {} } : where, deps),
    }
  }

  it('lists every skill in the prompt', () => {
    expect(groupingPrompt(SKILLS)).toContain('- b:z')
  })

  it('returns the groups and the call cost', async () => {
    const { result, logs } = run({ groups: [['a:x', 'b:y'], ['b:z']] })
    const { groups, usage } = await result
    expect(groups).toEqual([['a:x', 'b:y'], ['b:z']])
    expect(usage?.costUsd).toBe(0.002)
    expect(logs).toEqual([])
  })

  it('falls back to one group on an invalid answer and says so', async () => {
    const { result, logs } = run({ groups: [['a:x']] })
    expect((await result).groups).toEqual([SKILLS])
    expect(logs[0]).toContain('invalid grouping')
  })

  it('groups without settings', async () => {
    const { result } = run({ groups: [SKILLS] }, false, false)
    expect((await result).groups).toEqual([SKILLS])
  })

  it('falls back when the answer has no groups', async () => {
    const { result } = run(undefined)
    expect((await result).groups).toEqual([SKILLS])
  })

  it('falls back when the call fails and says so', async () => {
    const { result, logs } = run({}, true)
    expect((await result).groups).toEqual([SKILLS])
    expect(logs[0]).toContain('grouping failed')
  })
})
