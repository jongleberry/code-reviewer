import { describe, expect, it } from 'vitest'

import {
  parseRulesGroups,
  rulesGroupsLabel,
  rulesGroupsNote,
  savedRulesGroups,
} from './rules-groups-option.mts'

describe('parseRulesGroups', () => {
  it('is undefined without the flag and returns a known mode', () => {
    expect(parseRulesGroups({})).toBeUndefined()
    expect(parseRulesGroups({ 'rules-groups': 'plugin', select: true })).toBe('plugin')
  })

  it.each([
    [{ 'rules-groups': 'all', select: true }, 'unknown mode "all"'],
    [{ 'rules-groups': 'skill' }, 'needs --select'],
    [{ 'rules-groups': 'skill', select: true, 'no-rules': true }, '--no-rules'],
    [{ 'rules-groups': 'skill', select: true, 'loads-only': true }, '--loads-only'],
    [{ 'rules-groups': 'skill', select: true, excerpts: 'replace' }, '--excerpts'],
  ])('refuses %j', (values, message) => {
    expect(() => parseRulesGroups(values)).toThrow(message)
  })
})

describe('savedRulesGroups', () => {
  it('reads the saved mode and accepts a flag that matches it', () => {
    expect(savedRulesGroups(undefined, ['plugin', 'plugin'])).toBe('plugin')
    expect(savedRulesGroups('plugin', ['plugin'])).toBe('plugin')
    expect(savedRulesGroups(undefined, [null])).toBeUndefined()
    expect(savedRulesGroups('skill', [])).toBe('skill')
  })

  it('refuses a mix, with or without a flag', () => {
    expect(() => savedRulesGroups(undefined, ['plugin', null])).toThrow('not one arm')
    expect(() => savedRulesGroups('skill', ['plugin', 'skill'])).toThrow('not one arm')
  })

  it('refuses a flag that differs from the saved results', () => {
    expect(() => savedRulesGroups('skill', ['plugin'])).toThrow('with --rules-groups plugin')
    expect(() => savedRulesGroups('skill', [null])).toThrow('without --rules-groups')
  })
})

describe('rulesGroupsLabel', () => {
  it('maps each saved case to its groups', () => {
    const label = rulesGroupsLabel('source', [
      { caseId: 'a', record: { rulesGroups: 'source', groups: [['x'], []] } },
    ])
    expect(label).toEqual({ rulesGroups: 'source', groups: { a: [['x'], []] } })
  })

  it('is undefined when nothing was split', () => {
    expect(rulesGroupsLabel(undefined, [{ caseId: 'a', record: null }])).toBeUndefined()
  })

  it('names the mode in the note', () => {
    expect(rulesGroupsNote('haiku')).toContain('split by haiku')
  })
})
