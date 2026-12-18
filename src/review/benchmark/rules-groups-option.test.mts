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
  ])('refuses %j', (values, message) => {
    expect(() => parseRulesGroups(values)).toThrow(message)
  })
})

describe('savedRulesGroups', () => {
  it('prefers the flag, then the saved mode, and refuses a mix', () => {
    expect(savedRulesGroups('skill', ['plugin'])).toBe('skill')
    expect(savedRulesGroups(undefined, ['plugin', 'plugin'])).toBe('plugin')
    expect(savedRulesGroups(undefined, [null])).toBeUndefined()
    expect(() => savedRulesGroups(undefined, ['plugin', null])).toThrow('not one arm')
  })
})

describe('rulesGroupsLabel', () => {
  it('maps each saved case to its groups', () => {
    const label = rulesGroupsLabel('source', [
      { caseId: 'a', record: { rulesGroups: 'source', groups: [['x'], []] } },
      { caseId: 'b', record: null },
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
