import { describe, expect, it } from 'vitest'

import { parseCheckRun, parseLabels } from './settings-parse.mts'

const WHERE = 'acme.json labels'
const RULE = 'must be a non-empty string without quotes or control characters; ignored'

describe('parseLabels', () => {
  it('keeps the labels it is given, trimmed', () => {
    const problems: string[] = []
    expect(parseLabels({ requested: ' go ', held: 'wait' }, WHERE, problems)).toEqual({
      requested: 'go',
      held: 'wait',
    })
    expect(parseLabels(undefined, WHERE, problems)).toBeUndefined()
    expect(problems).toEqual([])
  })

  it('reports a non-object, unknown keys, and invalid names', () => {
    const problems: string[] = []
    expect(parseLabels([], WHERE, problems)).toBeUndefined()
    expect(
      parseLabels({ requested: '', processing: 3, held: 'a"b', extra: 'x' }, WHERE, problems),
    ).toBeUndefined()
    expect(problems).toEqual([
      `${WHERE}: must be an object; ignored`,
      `${WHERE}: unknown key "extra" ignored`,
      `${WHERE}: "requested" ${RULE}`,
      `${WHERE}: "processing" ${RULE}`,
      `${WHERE}: "held" ${RULE}`,
    ])
  })

  it('names a removed key in the problem, so the file and key can be deleted', () => {
    const problems: string[] = []
    expect(
      parseLabels({ completed: 'done', approval: 'ok', held: 'wait' }, WHERE, problems),
    ).toEqual({ held: 'wait' })
    expect(problems).toEqual([
      `${WHERE}: "completed" was removed; the check run records it, so delete the key`,
      `${WHERE}: "approval" was removed; the check run records it, so delete the key`,
    ])
  })
})

describe('parseCheckRun', () => {
  it('reads the name', () => {
    const problems: string[] = []
    expect(parseCheckRun({ name: ' Code review ' }, 'a checkRun', problems)).toEqual({
      name: 'Code review',
    })
    expect(parseCheckRun(undefined, 'a checkRun', problems)).toBeUndefined()
    expect(problems).toEqual([])
  })

  it('reports a non-object, a missing name, and unknown keys', () => {
    const problems: string[] = []
    expect(parseCheckRun('x', 'a checkRun', problems)).toBeUndefined()
    expect(parseCheckRun({ title: 'x' }, 'a checkRun', problems)).toBeUndefined()
    expect(problems).toEqual([
      'a checkRun: must be an object; ignored',
      'a checkRun: unknown key "title" ignored',
      `a checkRun: "name" ${RULE}`,
    ])
  })
})
