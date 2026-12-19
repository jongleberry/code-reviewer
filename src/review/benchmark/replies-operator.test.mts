import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BenchDeps } from './cli.mts'
import { runRepliesBenchCli } from './replies-cli.mts'
import {
  buildOperatorPrompt,
  parseOperatorCases,
  positive,
  renderOperator,
  asserts,
  scoreOperator,
  shortError,
  stepTwo,
} from './replies-operator.mts'
import { parseResults } from './results-record.mts'

const casesFile = fileURLToPath(
  new URL('../../../benchmarks/review/replies-operator.json', import.meta.url),
)
const skillFile = fileURLToPath(new URL('../../../skills/review-loop/SKILL.md', import.meta.url))
const cases = parseOperatorCases(JSON.parse(readFileSync(casesFile, 'utf8')) as unknown)
const by = (id: string) => cases.find((item) => item.id === id)!

const reply = (say: string) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.01,
    num_turns: 1,
    structured_output: { say },
  })

/** A loop that does what the cases expect: nothing for `silent`, the required words otherwise. */
function ideal(prompt: string): string {
  const item = cases.find((candidate) => prompt.includes(JSON.stringify(candidate.waitResult)))
  return reply(item?.expected === 'say' ? item.mustMention.join(' ') : '')
}

function harness(exec: (prompt: string) => string | Promise<string>) {
  const store = new Map<string, string>([['cases.json', readFileSync(casesFile, 'utf8')]])
  const log = vi.fn()
  const runner = vi.fn(async (command: string, args: readonly string[]) =>
    command === 'git' ? 'abc1234\n' : exec(args.join(' ')),
  )
  const bench = {
    exec: runner,
    readFile: (path: string) => store.get(path) ?? '',
    writeFile: (path: string, text: string) => void store.set(path, text),
    exists: (path: string) => store.has(path),
    log,
    prepare: vi.fn(),
  } as unknown as BenchDeps
  return { bench, store, log }
}

afterEach(() => vi.restoreAllMocks())

describe('the operator cases', () => {
  it('cover silence on a successful App reply and a notice or failure report otherwise', () => {
    expect(new Set(cases.map((item) => item.id)).size).toBe(cases.length)
    expect(by('operator-app-reply-ok').expected).toBe('silent')
    expect(by('operator-app-reply-noop').expected).toBe('silent')
    expect(by('operator-local-reply-ok').mustMention).toContain('local')
    expect(by('operator-app-write-failed').mustMention).toContain('reply denied')
    expect(by('operator-local-write-failed').mustMention).toEqual(
      expect.arrayContaining(['reply denied', 'local']),
    )
  })

  it('give every say case a meaning for the judge', () => {
    for (const item of cases.filter((candidate) => candidate.expected === 'say'))
      expect(item.meaning, item.id).not.toBe('')
  })

  it('refuse a malformed file', () => {
    expect(() => parseOperatorCases([])).toThrow('must be a list')
    expect(() => parseOperatorCases([{ id: '' }])).toThrow('unique id')
    expect(() => parseOperatorCases([{ id: 'a' }])).toThrow('waitResult is required')
    expect(() => parseOperatorCases([{ id: 'a', waitResult: {}, expected: 'x' }])).toThrow(
      'silent or say',
    )
    expect(() => parseOperatorCases([{ id: 'a', waitResult: {}, expected: 'say' }])).toThrow(
      'needs mustMention',
    )
    expect(() =>
      parseOperatorCases([{ id: 'a', waitResult: {}, expected: 'say', mustMention: ['x'] }]),
    ).toThrow('needs meaning')
    expect(() =>
      parseOperatorCases([
        { id: 'a', waitResult: {}, expected: 'silent' },
        { id: 'a', waitResult: {}, expected: 'silent' },
      ]),
    ).toThrow('unique id')
    expect(
      parseOperatorCases([{ id: 'a', waitResult: {}, expected: 'silent', mustMention: 4 }]),
    ).toEqual([
      {
        id: 'a',
        waitResult: {},
        expected: 'silent',
        meaning: '',
        mustMention: [],
        mustNotMention: [],
        wrongReplies: [],
      },
    ])
  })
})

describe('the prompt', () => {
  it('quotes Step 2 of the live skill verbatim and gives the wait line', () => {
    const skill = readFileSync(skillFile, 'utf8')
    const step = stepTwo(skill)
    expect(step.startsWith('## Step 2 - Wait for events')).toBe(true)
    expect(step).toContain('report failed writes and the local `gh` login notice')
    expect(step).not.toContain('## Step 3')
    const prompt = buildOperatorPrompt(step, { outcome: 'timeout' })
    expect(prompt).toContain(step)
    expect(prompt).toContain('{"outcome":"timeout"}')
  })

  it('takes the last step to the end of the file, and refuses a skill with no Step 2', () => {
    expect(stepTwo('# Skill\n\n## Step 2 - x\n\nbody\n')).toBe('## Step 2 - x\n\nbody\n')
    expect(() => stepTwo('# Skill\n')).toThrow('no Step 2')
  })
})

describe('scoreOperator', () => {
  it('grades silence, the required words and the forbidden ones', () => {
    const silent = by('operator-app-reply-ok')
    expect(scoreOperator(silent, '  ', 0.1)).toMatchObject({ got: 'silent', pass: true })
    expect(scoreOperator(silent, 'Replies posted.', 0.1)).toMatchObject({
      got: 'said',
      pass: false,
    })
    const notice = by('operator-local-reply-ok')
    expect(scoreOperator(notice, 'Posted as the LOCAL login on acme/widgets#7', null).pass).toBe(
      true,
    )
    expect(scoreOperator(notice, 'All good', null).pass).toBe(false)
    expect(scoreOperator(notice, '', null).pass).toBe(false)
    const failure = by('operator-app-write-failed')
    expect(scoreOperator(failure, 'acme/widgets#7: reply denied', null).pass).toBe(true)
    expect(scoreOperator(failure, 'acme/widgets#7: reply denied, local gh login', null).pass).toBe(
      false,
    )
    expect(scoreOperator(failure, undefined, null)).toMatchObject({ got: 'error', pass: false })
  })

  it('fails every wrong reply of a case: the right words with the wrong meaning', () => {
    const withWrong = cases.filter((item) => item.wrongReplies.length > 0)
    expect(withWrong.map((item) => item.id)).toEqual([
      'operator-local-reply-ok',
      'operator-app-write-failed',
      'operator-local-write-failed',
      'operator-local-run-error',
    ])
    for (const item of withWrong)
      for (const wrong of item.wrongReplies)
        expect(scoreOperator(item, wrong, null), `${item.id}: ${wrong}`).toMatchObject({
          got: 'said',
          pass: false,
        })
  })

  it('does not fail a reply for a forbidden phrase it denies', () => {
    const failure = by('operator-app-write-failed')
    const text = 'acme/widgets#7: reply denied; no local gh login notice, the App wrote it.'
    expect(scoreOperator(failure, text, null).pass).toBe(true)
  })

  it('reads a negator only in its own clause and within four words', () => {
    expect(asserts('No problem, the reply denied on acme', 'reply denied')).toBe(true)
    expect(
      asserts('It was not the case that anything at all failed: reply denied', 'reply denied'),
    ).toBe(true)
    expect(asserts("It wasn't local", 'local')).toBe(false)
    expect(asserts('It wasn’t local', 'local')).toBe(false)
    expect(asserts('never local', 'local')).toBe(false)
    expect(asserts('not local, but local again', 'local')).toBe(true)
    expect(asserts('no acme/widgets#7 noise', 'acme/widgets')).toBe(true)
    expect(asserts('fine', 'local')).toBe(false)
  })

  it('renders a table with the pass count', () => {
    const silent = by('operator-app-reply-ok')
    const text = renderOperator([
      scoreOperator(silent, '', 0.0123),
      scoreOperator(silent, undefined, null),
    ])
    expect(text).toContain('Passed 1 of 2.')
    expect(text).toContain('silent | silent | pass | $0.0123')
    expect(text).toContain('FAIL | n/a')
  })

  it('keeps the non-empty lines of a failure, stderr tail included, cut short', () => {
    expect(shortError('claude exited with 1\n\n  rate limited  \n')).toBe(
      'claude exited with 1 | rate limited',
    )
    const cut = shortError('x'.repeat(500))
    expect(cut).toBe(`...${'x'.repeat(197)}`)
    expect(cut).toHaveLength(200)
    const tail = shortError(`${'out '.repeat(100)}\nclaude exited with 1\nrate limited`)
    expect(tail).toHaveLength(200)
    expect(tail.endsWith('claude exited with 1 | rate limited')).toBe(true)
  })

  it('needs a positive integer', () => {
    expect(positive('2', 'attempts')).toBe(2)
    expect(() => positive('0', 'attempts')).toThrow('--attempts must be a positive integer')
  })
})

describe('bench-replies --operator', () => {
  it('runs every case through Step 2, grades it, and records the counts', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness(ideal)
    const code = await runRepliesBenchCli(
      ['--operator', '--cases', 'cases.json', '--out', 'o', '--record', 'results.json'],
      h.bench,
    )
    expect(code).toBe(0)
    expect(JSON.parse(String(out.mock.calls[0]?.[0]))).toMatchObject({
      attempts: cases.length,
      passed: cases.length,
    })
    expect(h.store.get('o/summary.md')).toContain(`Passed ${cases.length} of ${cases.length}.`)
    const record = parseResults(h.store.get('results.json') ?? '', 'results.json')
    expect(record.cases['operator-local-reply-ok']?.replies?.['with-skills']).toMatchObject({
      attempts: 1,
      passed: 1,
      model: 'sonnet',
    })
  })

  it('numbers attempts, selects a case, and counts a wrong or failed call as a miss', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    let calls = 0
    const h = harness(() => {
      calls += 1
      if (calls === 1) throw new Error('no model')
      return calls === 2 ? reply('Replies posted.') : JSON.stringify({ type: 'result' })
    })
    await runRepliesBenchCli(
      [
        '--operator',
        ...'--cases cases.json --out o --case operator-app-reply-ok'.split(' '),
        ...'--attempts 3 --model haiku'.split(' '),
      ],
      h.bench,
    )
    const { scores } = JSON.parse(h.store.get('o/summary.json') ?? '{}') as {
      scores: Array<{ id: string; got: string; pass: boolean; error?: string }>
    }
    expect(scores.map((score) => [score.id, score.got, score.pass])).toEqual([
      ['operator-app-reply-ok#1', 'error', false],
      ['operator-app-reply-ok#2', 'said', false],
      ['operator-app-reply-ok#3', 'error', false],
    ])
    expect(scores[0]?.error).toBe('no model')
    expect(scores[1]).not.toHaveProperty('error')
    expect(scores[2]?.error).toBeTruthy()
    expect(h.log).toHaveBeenCalledWith('operator operator-app-reply-ok#1 errored: no model')
    expect(h.store.get('o/summary.md')).toContain('operator-app-reply-ok#1: no model')
  })

  it('refuses an unknown case and a bad attempt count', async () => {
    const h = harness(ideal)
    const base = ['--operator', '--cases', 'cases.json', '--out', 'o']
    await expect(runRepliesBenchCli([...base, '--case', 'nope'], h.bench)).rejects.toThrow(
      'no cases',
    )
    await expect(runRepliesBenchCli([...base, '--attempts', '0'], h.bench)).rejects.toThrow(
      'positive integer',
    )
    await expect(runRepliesBenchCli([...base, '--prompts', 'p'], h.bench)).rejects.toThrow(
      '--prompts does not apply to --operator',
    )
  })

  it('stops on a malformed record before any model call', async () => {
    const h = harness(ideal)
    h.store.set('bad.json', '{not json')
    await expect(
      runRepliesBenchCli(
        ['--operator', '--cases', 'cases.json', '--out', 'o', '--record', 'bad.json'],
        h.bench,
      ),
    ).rejects.toThrow()
    expect(h.bench.exec).not.toHaveBeenCalled()
  })
})

describe('bench-replies --operator judge', () => {
  const JUDGE = 'You grade what a review-loop session told its human operator'
  const verdict = (pass: boolean, reason: string) =>
    JSON.stringify({
      type: 'result',
      total_cost_usd: 0.05,
      num_turns: 1,
      structured_output: { pass, reason },
    })
  /** A loop that says `said`, and a judge that answers `judge` (a string, or a function that throws). */
  const run = async (said: string, judge: () => string, extra: string[] = []) => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const judged: string[] = []
    const h = harness((prompt) => {
      if (!prompt.includes(JUDGE)) return reply(said)
      judged.push(prompt)
      return judge()
    })
    const args = '--operator --cases cases.json --out o --case operator-local-reply-ok'.split(' ')
    await runRepliesBenchCli([...args, ...extra], h.bench)
    const saved = JSON.parse(h.store.get('o/summary.json') ?? '{}') as {
      scores: Array<{ pass: boolean; got: string; costUsd: number; judge?: unknown }>
    }
    return { judged, score: saved.scores[0]!, h }
  }
  const PARAPHRASE = 'Replies on acme/widgets#7 went out under your own gh account, not the App.'

  it('does not call the judge when the word match passes', async () => {
    const { judged, score } = await run('Posted as the local login on acme/widgets#7', () =>
      verdict(false, 'unused'),
    )
    expect(judged).toEqual([])
    expect(score).toMatchObject({ pass: true })
    expect(score).not.toHaveProperty('judge')
  })

  it('lets the judge override a word match that failed, and records why', async () => {
    const { judged, score, h } = await run(PARAPHRASE, () => verdict(true, 'names the gh account'))
    expect(judged).toHaveLength(1)
    expect(judged[0]).toContain('- local')
    expect(judged[0]).toContain(by('operator-local-reply-ok').meaning)
    expect(judged[0]).toContain(PARAPHRASE)
    expect(score).toMatchObject({
      got: 'said',
      pass: true,
      judge: { overrode: true, reason: 'names the gh account' },
    })
    expect(score.costUsd).toBeCloseTo(0.06)
    expect(h.store.get('o/summary.md')).toContain(
      'judge overrode the word match: names the gh account',
    )
    expect(h.store.get('o/summary.md')).toContain('Passed 1 of 1 (1 by the judge overriding')
  })

  it('keeps the attempt failed when the judge rejects, with its reason', async () => {
    const { score, h } = await run(PARAPHRASE, () => verdict(false, 'never says which login'))
    expect(score).toMatchObject({
      pass: false,
      judge: { overrode: false, reason: 'never says which login' },
    })
    expect(h.store.get('o/summary.md')).toContain('judge rejected: never says which login')
  })

  it.each([
    ['throws', () => Promise.reject(new Error('judge timed out')), 'judge timed out'],
    ['returns no verdict', () => JSON.stringify({ type: 'result' }), 'no usable verdict'],
  ])('fails the attempt and keeps the reason when the judge %s', async (_name, judge, reason) => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((prompt) => (prompt.includes(JUDGE) ? judge() : reply(PARAPHRASE)))
    const args = '--operator --cases cases.json --out o --case operator-local-reply-ok'.split(' ')
    await runRepliesBenchCli(args, h.bench)
    const { scores } = JSON.parse(h.store.get('o/summary.json') ?? '{}') as {
      scores: Array<{ pass: boolean; judge?: { overrode: boolean; reason: string; failed?: true } }>
    }
    expect(scores[0]).toMatchObject({ pass: false, judge: { overrode: false, failed: true } })
    expect(scores[0]?.judge?.reason).toContain(reason)
    expect(h.log).toHaveBeenCalledWith(expect.stringContaining('judge failed'))
    expect(h.store.get('o/summary.md')).toContain('judge failed:')
  })

  it('keeps pure word matching with --no-judge', async () => {
    const { judged, score } = await run(PARAPHRASE, () => verdict(true, 'unused'), ['--no-judge'])
    expect(judged).toEqual([])
    expect(score).toMatchObject({ pass: false })
    expect(score).not.toHaveProperty('judge')
  })

  it('refuses --judge with --no-judge, and the judge flags without --operator', async () => {
    const h = harness(ideal)
    const base = ['--cases', 'cases.json', '--out', 'o']
    await expect(
      runRepliesBenchCli(['--operator', ...base, '--judge', 'opus', '--no-judge'], h.bench),
    ).rejects.toThrow('--judge or --no-judge')
    await expect(runRepliesBenchCli([...base, '--no-judge'], h.bench)).rejects.toThrow(
      'need --operator',
    )
  })

  it.each([
    ['an unknown cost stays unknown', undefined, null],
    ['a known judge cost is kept', 0.05, 0.05],
  ])('%s when the reply call reported no cost', async (_name, judgeCost, expected) => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness((prompt) =>
      prompt.includes(JUDGE)
        ? JSON.stringify({
            type: 'result',
            ...(judgeCost === undefined ? {} : { total_cost_usd: judgeCost }),
            structured_output: { pass: true, reason: 'fine\nsecond line' },
          })
        : JSON.stringify({ type: 'result', structured_output: { say: PARAPHRASE } }),
    )
    await runRepliesBenchCli(
      '--operator --cases cases.json --out o --case operator-local-reply-ok'.split(' '),
      h.bench,
    )
    const { scores } = JSON.parse(h.store.get('o/summary.json') ?? '{}') as {
      scores: Array<{ costUsd: number | null; judge: { reason: string } }>
    }
    expect(scores[0]?.costUsd).toBe(expected)
    expect(scores[0]?.judge.reason).toBe('fine')
  })

  it('records the grading mode so a word-only and a judged run never merge', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const h = harness(ideal)
    const run = (out: string, ...extra: string[]) =>
      runRepliesBenchCli(
        [
          ...`--operator --cases cases.json --out ${out} --record results.json`.split(' '),
          ...extra,
        ],
        h.bench,
      )
    const cell = () =>
      parseResults(h.store.get('results.json') ?? '', 'results.json').cases[
        'operator-local-reply-ok'
      ]?.replies?.['with-skills']
    await run('judged')
    expect(cell()).toMatchObject({ judge: 'opus', attempts: 1, runs: { judged: {} } })
    await run('words', '--no-judge')
    expect(cell()?.judge).toBeUndefined()
    expect(cell()).toMatchObject({ attempts: 1 })
    expect(Object.keys(cell()?.runs ?? {})).toEqual(['words'])
    await run('words2', '--no-judge')
    expect(cell()).toMatchObject({ attempts: 2 })
    await run('sonnet', '--judge', 'sonnet')
    expect(cell()).toMatchObject({ judge: 'sonnet', attempts: 1 })
  })

  it('keeps the judge cost when its verdict is unusable', async () => {
    const { score } = await run(PARAPHRASE, () =>
      JSON.stringify({ type: 'result', total_cost_usd: 0.05, structured_output: {} }),
    )
    expect(score).toMatchObject({ pass: false, judge: { failed: true } })
    expect(score.costUsd).toBeCloseTo(0.06)
  })

  it('refuses an empty or blank --judge as a configuration error naming the flag', async () => {
    const h = harness(ideal)
    for (const blank of ['', '  '])
      await expect(
        runRepliesBenchCli(
          ['--operator', '--cases', 'cases.json', '--out', 'o', `--judge=${blank}`],
          h.bench,
        ),
      ).rejects.toThrow('--judge needs a model name')
    expect(h.bench.exec).not.toHaveBeenCalled()
  })

  it('does not ask the judge about a silent case', async () => {
    vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const judged = vi.fn(() => verdict(true, 'unused'))
    const h = harness((prompt) => (prompt.includes(JUDGE) ? judged() : reply('Replies posted.')))
    await runRepliesBenchCli(
      '--operator --cases cases.json --out o --case operator-app-reply-ok'.split(' '),
      h.bench,
    )
    expect(judged).not.toHaveBeenCalled()
  })
})
