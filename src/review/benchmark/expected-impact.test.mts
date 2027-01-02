import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import { parseEvalCases, type EvalCase } from './cases.mts'
import {
  gradeExpectedImpact,
  parseExpectedImpact,
  renderExpectedImpact,
} from './expected-impact.mts'
import { gradeFixText, renderFixText, summarizeFixText } from './fix-text-fields.mts'
import { collectVerifierInput, verifierRunInputs } from './verifier-input.mts'
import { runVerifier } from './verifier-run.mts'

const ROOT = fileURLToPath(new URL('../../../benchmarks/review', import.meta.url))
const CASES = parseEvalCases(JSON.parse(readFileSync(`${ROOT}/impact.json`, 'utf8')), ROOT)
const CASE = CASES[0] as EvalCase
const plain = (item: EvalCase): EvalCase => {
  const { expectedImpact: _, ...rest } = item
  return rest as EvalCase
}
const NO_RESULTS = { readFile: () => '', exists: () => false }

describe('parseExpectedImpact', () => {
  it('reads one kind or a list, and is absent when the case declares none', () => {
    expect(parseExpectedImpact(undefined, 'c')).toEqual({})
    expect(parseExpectedImpact('ordinary', 'c')).toEqual({ expectedImpact: ['ordinary'] })
    expect(parseExpectedImpact(['ordinary', 'unsure'], 'c')).toEqual({
      expectedImpact: ['ordinary', 'unsure'],
    })
  })

  it.each([[[]], ['major'], [null], [['ordinary', 'ordinary']], [{ kind: 'ordinary' }]])(
    'rejects %j',
    (value) => {
      expect(() => parseExpectedImpact(value, 'cases[0]')).toThrow(ReviewError)
      expect(() => parseExpectedImpact(value, 'cases[0]')).toThrow('cases[0]: expectedImpact')
    },
  )
})

describe('the impact grade', () => {
  it('passes an accepted kind, and fails another kind or none', () => {
    expect(gradeExpectedImpact(['ordinary'], { kind: 'ordinary', basis: 'a fix' })).toEqual({
      passed: true,
      expected: ['ordinary'],
      kind: 'ordinary',
    })
    expect(gradeExpectedImpact(['ordinary'], { kind: 'maintenance' }).passed).toBe(false)
    expect(gradeExpectedImpact(['ordinary'], undefined)).toEqual({
      passed: false,
      expected: ['ordinary'],
    })
  })

  it('is counted and printed only for cases that declare one', () => {
    const item = { expectedImpact: ['ordinary' as const] }
    const grades = [
      gradeFixText(item, [], undefined, [], { kind: 'ordinary' }),
      gradeFixText(item, [], undefined, [], { kind: 'maintenance' }),
      gradeFixText({}, [], undefined, [], { kind: 'maintenance' }),
    ]
    expect(grades[2]).not.toHaveProperty('impact')
    const summary = summarizeFixText(grades)
    expect([summary.impactPassed, summary.impact]).toEqual([1, 2])
    expect(renderFixText(summary).join('\n')).toContain('Impact as expected: 1 of 2 cases')
    expect(renderExpectedImpact(0, 0)).toEqual([])
  })
})

describe('a case that declares an impact', () => {
  it('is verified with no pillar result, and only its key says that it is asked', () => {
    const input = collectVerifierInput(CASE, '/none', 'opus', NO_RESULTS)
    expect(input).toEqual({ findings: [], real: [], planted: [] })
    expect(collectVerifierInput(plain(CASE), '/none', 'opus', NO_RESULTS)).toBeNull()
    const run = { verifierPrompt: 'V', model: 'sonnet', maxTurns: 5 }
    expect(verifierRunInputs(CASE, input!, run, 'r')).not.toBe(
      verifierRunInputs(plain(CASE), input!, run, 'r'),
    )
  })

  it('is asked with the live block and schema, and another case is not', async () => {
    const calls: string[] = []
    const verify = (item: EvalCase) =>
      runVerifier(
        item,
        '/snap',
        [],
        { verifierPrompt: 'V', model: 'sonnet', maxTurns: 5 },
        async (_command, args) => {
          calls.push(args.join('\n'))
          const impact = { kind: 'ordinary', basis: 'a fix' }
          return JSON.stringify({
            type: 'result',
            subtype: 'success',
            is_error: false,
            structured_output: { summary: 's', findings: [], impact },
          })
        },
      )
    expect((await verify(CASE)).output.impact).toEqual({ kind: 'ordinary', basis: 'a fix' })
    expect((await verify(plain(CASE))).output).not.toHaveProperty('impact')
    expect(calls[0]).toContain('## Impact of the change')
    expect(calls[0]).toContain('"architectural","ordinary"')
    expect(calls[1]).not.toContain('"architectural"')
    expect(calls[1]).not.toContain('## Impact of the change')
  })
})
