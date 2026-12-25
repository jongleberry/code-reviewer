import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { splitDiff } from '../diff-files.mts'
import { SHIPPED_RUN_MD } from '../run/shipped-run-text.mts'
import { parseEvalCases, type EvalCase } from './cases.mts'
import { defaultBenchDeps, runReviewBenchCli, type PillarBenchDeps } from './cli.mts'
import { defaultExec } from './exec.mts'
import { parseRangeBytes, stageCaseRanges } from './range-case.mts'
import { prepareSnapshot } from './snapshot.mts'

const DIR = fileURLToPath(new URL('../../../benchmarks/review', import.meta.url))
const FILE = join(DIR, 'ranges.json')
const cases = (): EvalCase[] =>
  parseEvalCases(JSON.parse(readFileSync(FILE, 'utf8')) as unknown, DIR)
const byId = (id: string) => cases().find((item) => item.id === id) as EvalCase

const dirs: string[] = []
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'range-cases-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** The changed files of each range of a case, as `bench` stages them. */
async function filesByRange(item: EvalCase): Promise<string[][]> {
  const work = scratch()
  const { dir } = await prepareSnapshot(item, join(work, 'cache'), join(work, 'work'), defaultExec)
  return (stageCaseRanges(item, ['rules'], dir) ?? []).map((range) =>
    splitDiff(
      readFileSync(join(range.dir, 'INDEX.md'), 'utf8')
        .split('\n')
        .flatMap((line) => /`(.+\.patch)`/u.exec(line)?.[1] ?? [])
        .map((path) => readFileSync(path, 'utf8'))
        .join(''),
    ).map((file) => file.path),
  )
}

const FINDING = { severity: 'medium', title: 'Same', body: 'b', path: 'src/order.mts', line: 1 }

/** Runs `bench` on the shipped cases with a canned model answer, and keeps each prompt. */
async function bench(...args: string[]) {
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  const out = scratch()
  const prompts: string[] = []
  const deps: PillarBenchDeps = {
    ...defaultBenchDeps,
    exec: async (command, given, options) => {
      if (command === 'git') return defaultExec(command, given, options)
      if (given[0] === 'plugin') return '[]'
      prompts.push(given[1] as string)
      return JSON.stringify({ structured_output: { findings: [FINDING] } })
    },
    readFile: (path) =>
      path === 'prompts/_run.md'
        ? SHIPPED_RUN_MD
        : path.startsWith('prompts/')
          ? 'PILLAR'
          : readFileSync(path, 'utf8'),
    log: () => undefined,
    cwd: () => '/work',
    selection: {
      skills: () => [],
      select: async () => ({ selected: [], available: 0, usage: null }),
    },
    stageRules: async () => 'digest',
  }
  const run = runReviewBenchCli(
    ['--cases', FILE, '--out', out, '--prompts', 'prompts', ...args],
    deps,
  )
  const error = await run.then(
    () => undefined,
    (reason: Error) => reason.message,
  )
  const raw = (pillar: string, id: string) =>
    JSON.parse(readFileSync(join(out, 'raw', pillar, `${id}.json`), 'utf8'))
  return { prompts, error, raw }
}

describe('parseRangeBytes', () => {
  it('takes a positive integer or nothing', () => {
    expect(parseRangeBytes(undefined, 'c')).toEqual({})
    expect(parseRangeBytes(900, 'c')).toEqual({ rangeBytes: 900 })
    for (const value of [0, 1.5, '900'])
      expect(() => parseRangeBytes(value, 'c')).toThrow('c: rangeBytes must be a positive integer')
  })
})

describe('benchmarks/review/ranges.json', () => {
  it('puts the defect in a range after the first', async () => {
    const ranges = await filesByRange(byId('ranges-finding-in-range'))
    expect(ranges.findIndex((files) => files.includes('src/receipts.mts'))).toBeGreaterThan(0)
  })

  it('puts the raised version in another range than the schema', async () => {
    const ranges = await filesByRange(byId('ranges-companion-in-other-range'))
    const schema = ranges.find((files) => files.includes('src/schemas/order.mts'))
    expect(ranges.flat()).toContain('api/version.json')
    expect(schema).not.toContain('api/version.json')
  })

  it('has no raised version in any range of the twin', async () => {
    const ranges = await filesByRange(byId('ranges-companion-missing'))
    expect(ranges.flat()).toContain('src/schemas/order.mts')
    expect(ranges.flat()).not.toContain('api/version.json')
  })

  it('splits the since-diff of the follow-up, which lacks the version the pull request raised', async () => {
    const item = byId('ranges-companion-in-earlier-commit')
    const ranges = await filesByRange(item)
    expect(ranges.length).toBeGreaterThan(1)
    expect(ranges.flat()).toContain('src/schemas/order.mts')
    expect(ranges.flat()).not.toContain('api/version.json')
    const { rangeBytes: _rangeBytes, followUp: _followUp, ...whole } = item
    const first = await filesByRange({ ...whole, rangeBytes: item.rangeBytes as number })
    expect(first.flat()).toContain('api/version.json')
  })
})

describe('bench on a case with rangeBytes', () => {
  it('runs rules once per range with the first review lines, and counts a repeated finding once', async () => {
    const id = 'ranges-companion-in-other-range'
    const { prompts, error, raw } = await bench('--pillar', 'rules', '--case', id)
    expect(error).toBeUndefined()
    expect(prompts.length).toBeGreaterThan(1)
    prompts.forEach((prompt, at) => {
      expect(prompt).toContain(`your part of the diff, range ${at + 1} of ${prompts.length}`)
      expect(prompt).toMatch(/\.review\/files\.md`: every changed file, for context/u)
      expect(prompt).not.toContain('an index of per-file patches')
    })
    expect(raw('rules', id).findings).toHaveLength(1)
  })

  it('gives a follow-up its since-diff and the follow-up range line', async () => {
    const id = 'ranges-companion-in-earlier-commit'
    const { prompts } = await bench('--pillar', 'rules', '--case', id)
    expect(prompts.length).toBeGreaterThan(1)
    for (const prompt of prompts) {
      expect(prompt).toContain('This is a follow-up')
      expect(prompt).toContain('your part of those changes, range')
      expect(prompt).toMatch(/only when the whole pull request, listed in `.*\/files\.md`/u)
      expect(prompt).not.toContain('your part of the diff')
    }
  })

  it('shows any other pillar the whole diff in one run', async () => {
    const id = 'ranges-finding-in-range'
    const { prompts } = await bench('--loads-only', '--pillar', 'design', '--case', id)
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('an index of per-file patches')
    const both = await bench(
      '--loads-only',
      '--pillar',
      'design',
      '--pillar',
      'rules',
      '--case',
      id,
    )
    expect(both.prompts.filter((prompt) => !prompt.includes('your part of'))).toHaveLength(1)
  })

  it.each([
    [
      '--rules-groups',
      ['--select', '--rules-groups', 'skill'],
      'bench --rules-groups cannot run case',
    ],
    ['a diff cut to one range', ['--only-path', 'api/version.json'], 'the diff is one range at'],
  ])('stops before any model call with %s', async (_name, flags, message) => {
    const id = 'ranges-companion-in-other-range'
    const { prompts, error } = await bench('--pillar', 'rules', '--case', id, ...flags)
    expect(error).toContain(message)
    expect(prompts).toEqual([])
  })
})
