import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BenchDeps } from './cli.mts'
import { parseLearningsCases } from './learnings-cases.mts'
import { renderLearnings, runLearningsBenchCli, scoreLearnings } from './learnings-cli.mts'

const casesFile = fileURLToPath(
  new URL('../../../benchmarks/review/learnings.json', import.meta.url),
)
const promptFile = fileURLToPath(
  new URL('../../../skills/review/references/learnings.md', import.meta.url),
)
const cases = parseLearningsCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown)
const first = cases[0] as (typeof cases)[number]

const answer = (applies: unknown) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.001,
    num_turns: 1,
    structured_output: { applies },
  })

function deps(exec: BenchDeps['exec']) {
  const files = new Map<string, string>()
  const bench = {
    exec,
    readFile: (path: string) =>
      path === 'cases.json' ? readFileSync(casesFile, 'utf8') : readFileSync(promptFile, 'utf8'),
    writeFile: (path: string, text: string) => void files.set(path, text),
    log: vi.fn(),
  } as unknown as BenchDeps
  return { bench, files }
}

afterEach(() => vi.restoreAllMocks())

describe('the learnings cases', () => {
  it('each name ids they offer, and every case excludes at least one learning', () => {
    expect(new Set(cases.map((item) => item.id)).size).toBe(cases.length)
    expect(cases.every((item) => item.excluded.length > 0)).toBe(true)
    expect(cases.some((item) => item.expected.length === 0)).toBe(true)
  })

  it.each([
    ['not a list', [], 'must be a list'],
    ['no id', [{ id: '' }], 'unique id'],
    ['no paths', [{ id: 'a', title: 't', paths: [] }], 'paths list'],
    ['no id lists', [{ id: 'a', title: 't', paths: ['a'], expected: 'x' }], 'lists of ids'],
    [
      'nothing offered',
      [{ id: 'a', title: 't', paths: ['a'], expected: [], excluded: [] }],
      'offered',
    ],
    [
      'an offered learning without its fields',
      [{ id: 'a', title: 't', paths: ['a'], expected: [], excluded: [], offered: [{ id: 'x' }] }],
      'needs id, title',
    ],
    ['an id it does not offer', [{ ...first, expected: ['nope'] }], 'nope is not offered'],
    [
      'an id both expected and excluded',
      [{ ...first, excluded: [...first.excluded, ...first.expected] }],
      'both expected and excluded',
    ],
  ])('refuses %s', (_name, raw, message) => {
    expect(() => parseLearningsCases(raw)).toThrow(message)
  })
})

describe('scoreLearnings', () => {
  it('passes when every expected id is kept and no excluded one', () => {
    expect(scoreLearnings(first, first.expected, 0.001).pass).toBe(true)
    const missed = scoreLearnings(first, [], 0.001)
    expect(missed).toMatchObject({ pass: false, missed: first.expected })
    const wrongly = scoreLearnings(first, [...first.expected, ...first.excluded], null)
    expect(wrongly).toMatchObject({ pass: false, wrongly: first.excluded })
    expect(scoreLearnings(first, undefined, null, 'boom')).toMatchObject({
      pass: false,
      error: 'boom',
    })
  })

  it('renders each attempt as a table row', () => {
    const text = renderLearnings([
      scoreLearnings(first, first.expected, 0.0012),
      scoreLearnings(first, undefined, null, 'boom'),
      scoreLearnings(first, first.excluded, null),
    ])
    expect(text).toContain('Passed 1 of 3.')
    expect(text).toContain('| pass | $0.0012 |')
    expect(text).toContain('| error: boom | n/a |')
    expect(text).toContain('| FAIL | n/a |')
  })
})

describe('runLearningsBenchCli', () => {
  it('runs the live step on the chosen cases and grades what it keeps', async () => {
    const exec = vi.fn(async () => answer(first.expected.map((id) => ({ id, why: 'applies' }))))
    const { bench, files } = deps(exec)
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    await runLearningsBenchCli(
      [
        '--cases',
        'cases.json',
        '--out',
        'o',
        '--case',
        first.id,
        '--attempts',
        '2',
        '--model',
        'sonnet',
      ],
      bench,
    )
    expect(exec).toHaveBeenCalledTimes(2)
    const args = exec.mock.calls[0] as unknown as [string, string[]]
    expect(args[1][args[1].indexOf('--model') + 1]).toBe('sonnet')
    const saved = JSON.parse(files.get('o/summary.json') as string)
    expect(saved.model).toBe('sonnet')
    expect(
      saved.scores.map((score: { id: string; pass: boolean }) => [score.id, score.pass]),
    ).toEqual([
      [`${first.id}#1`, true],
      [`${first.id}#2`, true],
    ])
    expect(files.get('o/summary.md')).toContain('Passed 2 of 2.')
    expect(JSON.parse(String(write.mock.calls[0]?.[0]))).toMatchObject({ attempts: 2, passed: 2 })
  })

  it('records a failed call as an error and runs the step default without --model', async () => {
    const exec = vi.fn(async () => {
      throw new Error('claude exited with 1')
    })
    const { bench, files } = deps(exec)
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    await runLearningsBenchCli(['--cases', 'cases.json', '--out', 'o', '--case', first.id], bench)
    const saved = JSON.parse(files.get('o/summary.json') as string)
    expect(saved.model).toBe('step default (small tier)')
    expect(saved.scores[0]).toMatchObject({ pass: false, error: expect.stringContaining('exited') })
  })

  it.each([
    [['--out', 'o'], 'needs --cases and --out'],
    [['--cases', 'cases.json', '--out', 'o', '--case', 'none'], 'found no cases'],
    [['--cases', 'cases.json', '--out', 'o', '--attempts', '0'], 'positive integer'],
  ])('refuses %j', async (args, message) => {
    const { bench } = deps(vi.fn())
    await expect(runLearningsBenchCli(args, bench)).rejects.toThrow(message)
  })
})
