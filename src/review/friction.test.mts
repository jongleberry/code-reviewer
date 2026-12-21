import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  FRICTION_KINDS,
  FRICTION_MAX_PER_REVIEW,
  FRICTION_MAX_PER_STEP,
  FRICTION_SCHEMA,
  FRICTION_WHAT_MAX,
  checkedFriction,
  checkedUnfinished,
  UNFINISHED_REASON_MAX,
  frictionRows,
  readFrictionRows,
} from './friction.mts'

const prompt = (path: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../skills/review/references/${path}`, import.meta.url)),
    'utf8',
  )

describe('checkedFriction', () => {
  it('keeps an entry with its kind and text', () => {
    expect(
      checkedFriction([{ kind: 'rule-conflict', what: 'AGENTS.md and CLAUDE.md disagree.' }]),
    ).toEqual([{ kind: 'rule-conflict', what: 'AGENTS.md and CLAUDE.md disagree.' }])
  })

  it('treats absent, empty and non-list values as no friction', () => {
    expect(checkedFriction(undefined)).toEqual([])
    expect(checkedFriction([])).toEqual([])
    expect(checkedFriction('tool-denied')).toEqual([])
  })

  it('drops an entry that is not an object with text', () => {
    expect(
      checkedFriction([null, 'x', { kind: 'other' }, { kind: 'other', what: 3 }, { what: '  ' }]),
    ).toEqual([])
  })

  it('turns a kind outside the list into other', () => {
    expect(checkedFriction([{ kind: 'slow', what: 'It was slow.' }])).toEqual([
      { kind: 'other', what: 'It was slow.' },
    ])
  })

  it('neutralises control characters and collapses white space', () => {
    const [entry] = checkedFriction([
      { kind: 'tool-denied', what: ' Read\u0000 of\u001b[31m a\n\nfile was\tdenied. ' },
    ])
    expect(entry?.what).toBe('Read of [31m a file was denied.')
  })

  it('bounds the length and the count', () => {
    const [long] = checkedFriction([{ kind: 'too-large', what: 'x'.repeat(1000) }])
    expect(long?.what).toHaveLength(FRICTION_WHAT_MAX)
    expect(long?.what.endsWith('…')).toBe(true)
    const many = Array.from({ length: 9 }, (_, at) => ({ kind: 'other', what: `n${at}` }))
    expect(checkedFriction(many)).toHaveLength(FRICTION_MAX_PER_STEP)
  })
})

describe('frictionRows', () => {
  it('names each entry with its step, in order, and bounds the review', () => {
    const entry = { kind: 'other' as const, what: 'w' }
    expect(
      frictionRows([
        { step: 'pillar:rules', friction: [entry] },
        { step: 'pillar:design', friction: undefined },
        { step: 'verifier', friction: [entry, entry] },
      ]),
    ).toEqual([
      { step: 'pillar:rules', ...entry },
      { step: 'verifier', ...entry },
      { step: 'verifier', ...entry },
    ])
    const flood = Array.from({ length: 10 }, (_, at) => ({
      step: `pillar:p${at}`,
      friction: [entry, entry, entry],
    }))
    expect(frictionRows(flood)).toHaveLength(FRICTION_MAX_PER_REVIEW)
  })
})

describe('readFrictionRows', () => {
  it('reads saved rows and drops one without a step or text', () => {
    expect(
      readFrictionRows([
        { step: 'verifier', kind: 'tool-denied', what: 'Denied.' },
        { step: 7, kind: 'other', what: 'x' },
        { kind: 'other', what: 'no step' },
        { step: 'verifier', kind: 'other' },
        'junk',
      ]),
    ).toEqual([{ step: 'verifier', kind: 'tool-denied', what: 'Denied.' }])
    expect(readFrictionRows(undefined)).toEqual([])
  })

  it('bounds the rows of a saved report', () => {
    const rows = Array.from({ length: 30 }, () => ({ step: 's', kind: 'other', what: 'w' }))
    expect(readFrictionRows(rows)).toHaveLength(FRICTION_MAX_PER_REVIEW)
  })
})

describe('the friction schema and prompts', () => {
  it('offers exactly the kinds in the list', () => {
    expect(FRICTION_SCHEMA.items.properties.kind.enum).toEqual(FRICTION_KINDS)
    expect(FRICTION_SCHEMA.items.required).toEqual(['kind', 'what'])
  })

  it.each(['pillars/_contract.md', 'verifier.md'])(
    'tells %s every kind, before its Output section',
    (path) => {
      const text = prompt(path)
      const section = text.slice(text.indexOf('## Friction'), text.indexOf('## Output'))
      expect(section).toContain('## Friction')
      for (const kind of FRICTION_KINDS) expect(section).toContain(`\`${kind}\``)
      expect(section).toContain('Never speculate')
      expect(section).toContain('An empty or absent `friction` is the normal')
    },
  )
})

describe('checkedUnfinished', () => {
  it('treats absent, true and non-boolean values as complete', () => {
    expect(checkedUnfinished({})).toBeUndefined()
    expect(checkedUnfinished({ complete: true, incompleteReason: 'ignored' })).toBeUndefined()
    expect(checkedUnfinished({ complete: 'false' })).toBeUndefined()
  })

  it('returns the reason of a step that says it did not finish, neutralised and bound', () => {
    expect(
      checkedUnfinished({ complete: false, incompleteReason: ' parallel\nreads  failed ' }),
    ).toBe('parallel reads failed')
    const long = checkedUnfinished({ complete: false, incompleteReason: 'x'.repeat(1000) })
    expect(long).toHaveLength(UNFINISHED_REASON_MAX)
  })

  it('gives a fixed reason when the step says false without one', () => {
    expect(checkedUnfinished({ complete: false })).toMatch(/did not review every changed patch/)
    expect(checkedUnfinished({ complete: false, incompleteReason: '  ' })).toMatch(/did not review/)
  })
})
