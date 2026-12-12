import { describe, expect, it } from 'vitest'

import { claudeArgs } from '../../harness/claude-args.mts'
import { readResult } from '../../harness/claude-stream.mts'
import type { Finding } from '../finding.mts'
import type { EvalCase, ExpectedFinding } from './cases.mts'
import { judgeInputs } from './judge-all.mts'
import { collectVerifierInput } from './verifier-input.mts'
import { buildVerifierPrompt } from './verifier-prompt.mts'
import { runVerifier, verifierRequest } from './verifier-run.mts'
import { validateVerifierOutput } from './verifier-validate.mts'

const expected = (overrides: Partial<ExpectedFinding>): ExpectedFinding => ({
  pillar: 'design',
  severity: 'high',
  path: 'a.ts',
  lines: [1, 2],
  claim: 'c',
  ...overrides,
})

const finding = (overrides: Partial<Finding> = {}): Finding => ({
  pillar: 'design',
  severity: 'high',
  title: 't',
  body: 'b',
  ...overrides,
})

const ITEM: EvalCase = {
  id: 'p1',
  repo: 'acme/widgets',
  pr: 1,
  title: 'T',
  baseSha: 'a',
  headSha: 'b',
  kind: 'positive',
  reason: '',
  expected: [
    expected({ pillar: 'correctness', claim: 'x' }),
    expected({ claim: 'y' }),
    expected({ claim: 'z' }),
  ],
}

function files(entries: Record<string, unknown>) {
  const store = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]))
  return {
    readFile: (path: string) => store.get(path) as string,
    exists: (path: string) => store.has(path),
  }
}

describe('collectVerifierInput', () => {
  it('concatenates pillar findings, labels judged ones, and plants copies', () => {
    const correctness = [finding({ pillar: 'correctness', title: 'c0' })]
    const design = [finding({ title: 'd0' }), finding({ title: 'd1' })]
    const designExpected = ITEM.expected.slice(1)
    const deps = files({
      'f/raw/correctness/p1.json': {
        findings: correctness,
        judged: {
          model: 'sonnet',
          inputs: judgeInputs(ITEM.expected.slice(0, 1), correctness),
          assignment: [0],
        },
      },
      'f/raw/design/p1.json': {
        findings: design,
        judged: {
          model: 'sonnet',
          inputs: judgeInputs(designExpected, design),
          assignment: [null, 1],
        },
      },
      'f/raw/rules/p1.json': { error: 'boom' },
      'f/raw/security/p1.json': { findings: [finding({ pillar: 'security' })] },
    })
    const input = collectVerifierInput(ITEM, 'f', 'sonnet', deps)
    expect(input?.real).toEqual([
      [0, 0],
      [2, 2],
    ])
    expect(input?.planted).toEqual([
      [0, 4],
      [2, 5],
    ])
    expect(input?.findings.map((entry) => [entry.pillar, entry.title])).toEqual([
      ['correctness', 'c0'],
      ['design', 'd0'],
      ['design', 'd1'],
      ['security', 't'],
      ['design', 'c0'],
      ['correctness', 'd1'],
    ])
  })

  it('leaves the correctness comparison arm of a coverage case out of the verifier input', () => {
    const coverageExpected = expected({
      pillar: 'coverage' as ExpectedFinding['pillar'],
      claim: 'k',
    })
    const item: EvalCase = { ...ITEM, expected: [coverageExpected], coverageFiles: ['a.ts'] }
    const coverage = [finding({ pillar: 'coverage' as Finding['pillar'], title: 'k0' })]
    const deps = files({
      'f/raw/coverage/p1.json': {
        findings: coverage,
        judged: {
          model: 'sonnet',
          inputs: judgeInputs([coverageExpected], coverage),
          assignment: [0],
        },
      },
      'f/raw/correctness/p1.json': { findings: [finding({ pillar: 'correctness', title: 'c0' })] },
    })
    const input = collectVerifierInput(item, 'f', 'sonnet', deps)
    expect(input?.real).toEqual([[0, 0]])
    expect(input?.findings.map((entry) => entry.title)).toEqual(['k0', 'k0'])
    expect(
      collectVerifierInput(
        item,
        'f',
        'sonnet',
        files({ 'f/raw/correctness/p1.json': { findings: [finding()] } }),
      ),
    ).toBeNull()
  })

  it('refuses a labeled pillar whose findings are not judged', () => {
    const deps = files({ 'f/raw/design/p1.json': { findings: [finding()] } })
    expect(() => collectVerifierInput(ITEM, 'f', 'sonnet', deps)).toThrow(
      'design findings are not judged by sonnet.',
    )
  })

  it('returns null when no pillar result exists', () => {
    expect(collectVerifierInput(ITEM, 'f', 'sonnet', files({}))).toBeNull()
    expect(
      collectVerifierInput(ITEM, 'f', 'sonnet', files({ 'f/raw/design/p1.json': { error: 'x' } })),
    ).toBeNull()
  })

  it('gives a case that expects a congruence finding an empty input', () => {
    const item = { ...ITEM, expected: [expected({ pillar: 'congruence' })] }
    expect(collectVerifierInput(item, 'f', 'sonnet', files({}))).toEqual({
      findings: [],
      real: [],
      planted: [],
    })
  })
})

describe('verifier run', () => {
  it('builds a prompt with the bench note and indexed findings', () => {
    const prompt = buildVerifierPrompt('  Verifier  ', ITEM, [finding()])
    expect(prompt.startsWith('Verifier\n\n## Benchmark run')).toBe(true)
    expect(prompt).toContain('Do not dispatch subagents')
    expect(prompt).toContain('"index": 0')
  })

  it('points at the rules index only when rules are staged', () => {
    expect(buildVerifierPrompt('V', ITEM, [finding()])).not.toContain('rules/INDEX.md')
    expect(buildVerifierPrompt('V', ITEM, [finding()], true)).toContain('.review/rules/INDEX.md`')
  })

  it('passes read-only tools and the schema', () => {
    const args = claudeArgs(verifierRequest('P', 'opus', 9))
    expect(args.slice(0, 4)).toEqual(['-p', 'P', '--model', 'opus'])
    expect(args[args.indexOf('--max-turns') + 1]).toBe('9')
    expect(args).toContain('--strict-mcp-config')
    expect(args).toContain('{"advisorModel":""}')
    const settings = { enabledPlugins: { 'skills@m': true } }
    const limited = claudeArgs(verifierRequest('P', 'opus', 9, true, settings))
    expect(JSON.parse(limited[limited.indexOf('--settings') + 1] as string)).toEqual({
      ...settings,
      advisorModel: '',
    })
    expect(args).toContain('Read,Grep,Glob')
    expect(claudeArgs(verifierRequest('P', 'opus', 9, true))).toContain('Read,Grep,Glob,Skill')
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1] as string).required).toEqual([
      'summary',
      'findings',
    ])
  })

  const out = (structured: unknown) => JSON.stringify({ structured_output: structured })
  const parse = (stdout: string, inputCount: number) =>
    validateVerifierOutput(readResult(stdout).structured, inputCount)

  it('parses findings and their sources', () => {
    const parsed = parse(out({ summary: ' S ', findings: [{ ...finding(), sources: [0, 1] }] }), 2)
    expect(parsed).toEqual({
      summary: 'S',
      findings: [finding()],
      questions: [],
      sources: [[0, 1]],
    })
  })

  it('carries the friction the verifier reported, checked, and omits it when none', () => {
    const friction = [
      { kind: 'tool-denied', what: 'Read of rules/INDEX.md was denied.' },
      { kind: 'bogus', what: ' ' },
    ]
    expect(parse(out({ summary: 's', findings: [], friction }), 0).friction).toEqual([
      { kind: 'tool-denied', what: 'Read of rules/INDEX.md was denied.' },
    ])
    expect(parse(out({ summary: 's', findings: [], friction: [] }), 0)).not.toHaveProperty(
      'friction',
    )
  })

  it('carries questions and fails on a malformed one rather than dropping it', () => {
    const ask = { question: 'Q?', askOf: 'author', why: 'W' }
    expect(parse(out({ summary: 's', findings: [], questions: [ask] }), 0).questions).toEqual([ask])
    expect(() =>
      parse(out({ summary: 's', findings: [], questions: [{ question: 'Q?' }] }), 0),
    ).toThrow('questions[0].askOf')
  })

  it('rejects missing output and invalid sources', () => {
    expect(() => parse('null', 1)).toThrow('no structured findings')
    expect(() => parse(out({ findings: 'x' }), 1)).toThrow('no structured findings')
    for (const sources of [undefined, [1], [-1], [0.5], 'x']) {
      expect(() => parse(out({ summary: '', findings: [{ ...finding(), sources }] }), 1)).toThrow(
        'findings[0].sources must list input indexes.',
      )
    }
    expect(() => parse(out({ summary: '', findings: [null] }), 1)).toThrow('findings[0].sources')
  })

  it('runs claude in the snapshot directory', async () => {
    const calls: Array<string | undefined> = []
    const result = await runVerifier(
      ITEM,
      '/snap',
      [finding()],
      { verifierPrompt: 'V', model: 'opus', maxTurns: 5 },
      async (command, _args, options) => {
        calls.push(`${command} ${options?.cwd}`)
        return out({ summary: 's', findings: [] })
      },
    )
    expect(calls).toEqual(['claude /snap'])
    expect(result.output).toEqual({ summary: 's', findings: [], questions: [], sources: [] })
    expect(result.usage.byModel).toEqual({})
  })

  it('lets the verifier name the guard pillar only when a guard finding is planted', async () => {
    const schemas: string[] = []
    const run = (findings: Finding[]) =>
      runVerifier(
        ITEM,
        '/snap',
        findings,
        { verifierPrompt: 'V', model: 'opus', maxTurns: 5 },
        async (_command, args) => {
          schemas.push(args[args.indexOf('--json-schema') + 1] as string)
          return out({ summary: 's', findings: [] })
        },
      )
    await run([finding()])
    await run([finding({ pillar: 'guard' as Finding['pillar'] })])
    expect(schemas[0]).not.toContain('"guard"')
    expect(schemas[1]).toContain('"guard"')
  })

  it('lets the verifier name the coverage pillar only when a coverage finding is planted', async () => {
    const schemas: string[] = []
    const run = (findings: Finding[]) =>
      runVerifier(
        ITEM,
        '/snap',
        findings,
        { verifierPrompt: 'V', model: 'opus', maxTurns: 5 },
        async (_command, args) => {
          schemas.push(args[args.indexOf('--json-schema') + 1] as string)
          return out({ summary: 's', findings: [] })
        },
      )
    await run([finding()])
    await run([finding({ pillar: 'coverage' as Finding['pillar'] })])
    expect(schemas[0]).not.toContain('"coverage"')
    expect(schemas[1]).toContain('"coverage"')
  })
})
