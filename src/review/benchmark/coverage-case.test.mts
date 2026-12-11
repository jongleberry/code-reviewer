import { describe, expect, it } from 'vitest'

import { coveragePillarText } from '../run/coverage-step.mts'
import type { PillarOutput } from '../run/pillar-output.mts'
import {
  coverageFilesFor,
  coverageGroups,
  parseCoverageFiles,
  runCoverageGroups,
} from './coverage-case.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { describeStepFailure, StepFailure } from '../../harness/runner.mts'
import type { Usage } from './usage.mts'
import type { EvalCase } from './cases.mts'

const DIFF = [
  'diff --git a/src/a.mts b/src/a.mts',
  '--- a/src/a.mts',
  '+++ b/src/a.mts',
  '@@ -1 +1,2 @@',
  ' keep',
  '+added',
  'diff --git "a/src/caf\\303\\251.mts" "b/src/caf\\303\\251.mts"',
  '--- "a/src/caf\\303\\251.mts"',
  '+++ "b/src/caf\\303\\251.mts"',
  '@@ -1,2 +1 @@',
  '-gone',
  '-gone too',
  '+new',
].join('\n')

const NO_USAGE: Usage = {
  costUsd: null,
  turns: null,
  durationMs: null,
  inputTokens: null,
  outputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  byModel: {},
}

const RAN = { harness: 'claude', model: 'sonnet', waitedMs: 0 }

const files = (count: number) => Array.from({ length: count }, (_, at) => `src/f${at}.mts`)

const item = (coverageFiles: string[] | undefined) =>
  ({ id: 'c1', coverageFiles }) as unknown as EvalCase

describe('parseCoverageFiles', () => {
  it('is absent when the case declares none', () => {
    expect(parseCoverageFiles(undefined, 'cases[0]')).toBeUndefined()
  })

  it('returns a list of distinct paths', () => {
    expect(parseCoverageFiles(['src/a.mts', 'src/b.mts'], 'cases[0]')).toEqual([
      'src/a.mts',
      'src/b.mts',
    ])
  })

  it.each([
    ['a string', 'src/a.mts'],
    ['an empty list', []],
    ['a non-string entry', ['src/a.mts', 3]],
    ['an empty path', ['']],
    ['a repeated path', ['src/a.mts', 'src/a.mts']],
    ['more files than the live step covers', files(37)],
  ])('rejects %s', (_name, value) => {
    expect(() => parseCoverageFiles(value, 'cases[0]')).toThrow(
      'cases[0]: coverageFiles must be a non-empty list of at most 36 distinct file paths',
    )
  })

  it('accepts more files than one subagent takes, up to what the live step splits', () => {
    expect(parseCoverageFiles(files(7), 'cases[0]')).toEqual(files(7))
    expect(parseCoverageFiles(files(36), 'cases[0]')).toHaveLength(36)
  })
})

describe('coverageFilesFor', () => {
  it('gives each path its changed lines and the snapshot patch file the live step would read', () => {
    expect(coverageFilesFor(item(['src/café.mts', 'src/a.mts']), DIFF)).toEqual([
      { path: 'src/café.mts', lines: 3, patch: '.review/diff/0002.patch' },
      { path: 'src/a.mts', lines: 1, patch: '.review/diff/0001.patch' },
    ])
  })

  it('stops a path the diff does not change before any model call', () => {
    expect(() => coverageFilesFor(item(['src/missing.mts']), DIFF)).toThrow(
      'c1: coverageFiles names src/missing.mts, which the diff does not change',
    )
  })

  it('has no files for a case that declares none', () => {
    expect(coverageFilesFor(item(undefined), DIFF)).toEqual([])
  })
})

const reviewed = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    path: `src/f${at}.mts`,
    lines: count - at,
    patch: `.review/diff/${String(at + 1).padStart(4, '0')}.patch`,
  }))

describe('coverageGroups', () => {
  it('keeps up to one subagent of files as one group, in list order', () => {
    expect(coverageGroups(reviewed(6))).toEqual([reviewed(6)])
  })

  it('splits a longer list the way the live step does, one group per six files', () => {
    const groups = coverageGroups(reviewed(18))
    expect(groups).toHaveLength(3)
    expect(groups.every((group) => group.length === 6)).toBe(true)
    expect(
      groups
        .flat()
        .map((file) => file.path)
        .toSorted(),
    ).toEqual(
      reviewed(18)
        .map((file) => file.path)
        .toSorted(),
    )
  })
})

describe('runCoverageGroups', () => {
  const output = (name: string, cost: number): PillarOutput => ({
    findings: [{ severity: 'low', title: name, body: 'b', pillar: COVERAGE_PILLAR }],
    friction: [],
    skills: ['s', name],
    reads: [name],
    searches: ['q'],
    usage: { ...NO_USAGE, costUsd: cost, turns: 2 },
  })

  it('runs one call with the unchanged prompt for a single group', async () => {
    const prompts: string[] = []
    const result = await runCoverageGroups('PROMPT', [reviewed(2)], async (text) => {
      prompts.push(text)
      return output('a', 1)
    })
    expect(prompts).toEqual([coveragePillarText('PROMPT', reviewed(2))])
    expect(result).toEqual(output('a', 1))
  })

  it('runs one call per group in order and merges findings and reads, summing cost and turns', async () => {
    const groups = [reviewed(1), reviewed(2), reviewed(3)]
    const seen: string[] = []
    const result = await runCoverageGroups('PROMPT', groups, async (text) => {
      seen.push(text)
      return output(`g${seen.length}`, 1)
    })
    expect(seen).toEqual(groups.map((group) => coveragePillarText('PROMPT', group)))
    expect(result.findings.map((finding) => finding.title)).toEqual(['g1', 'g2', 'g3'])
    expect(result.reads).toEqual(['g1', 'g2', 'g3'])
    expect(result.skills).toEqual(['s', 'g1', 'g2', 'g3'])
    expect(result.searches).toEqual(['q'])
    expect(result.usage.costUsd).toBe(3)
    expect(result.usage.turns).toBe(6)
  })

  it('joins the shell commands of the groups that recorded them, in run order', async () => {
    const recorded = [undefined, ['exit 0: cat a'], ['exit 0: cat b']]
    let at = 0
    const result = await runCoverageGroups(
      'PROMPT',
      [reviewed(1), reviewed(2), reviewed(3)],
      async () => {
        const commands = recorded[at]
        at += 1
        return { ...output('g', 1), ...(commands === undefined ? {} : { commands }) }
      },
    )
    expect(result.commands).toEqual(['exit 0: cat a', 'exit 0: cat b'])
    expect(
      (await runCoverageGroups('PROMPT', [reviewed(1)], async () => output('g', 1))).commands,
    ).toBeUndefined()
  })

  it('runs the groups one after another, so --jobs holds', async () => {
    let running = 0
    let most = 0
    await runCoverageGroups('PROMPT', [reviewed(1), reviewed(2), reviewed(3)], async () => {
      running += 1
      most = Math.max(most, running)
      await Promise.resolve()
      running -= 1
      return output('ok', 1)
    })
    expect(most).toBe(1)
  })

  it('fails the case at the first group that fails, and starts no later group', async () => {
    const seen: string[] = []
    const run = runCoverageGroups(
      'PROMPT',
      [reviewed(1), reviewed(2), reviewed(3)],
      async (text) => {
        seen.push(text)
        if (seen.length === 2) throw new Error('group failed')
        return output('ok', 1)
      },
    )
    await expect(run).rejects.toThrow('group failed')
    expect(seen).toHaveLength(2)
  })

  it('keeps the usage of the groups that finished on the failure, and none of their findings', async () => {
    let calls = 0
    const error = await runCoverageGroups('PROMPT', [reviewed(1), reviewed(2)], async () => {
      calls += 1
      if (calls === 2)
        throw new StepFailure('group failed', { ...NO_USAGE, costUsd: 5, turns: 3 }, RAN, null)
      return output('ok', 1)
    }).catch((caught) => caught)
    const failure = describeStepFailure(error)
    expect(failure.message).toBe('group failed')
    expect(failure.usage?.costUsd).toBe(6)
    expect(failure.usage?.turns).toBe(5)
    expect(error).not.toHaveProperty('findings')
  })

  it('keeps the usage of finished groups when the failure carries none', async () => {
    let calls = 0
    const error = await runCoverageGroups('PROMPT', [reviewed(1), reviewed(2)], async () => {
      calls += 1
      if (calls === 2) throw new Error('group failed')
      return output('ok', 1)
    }).catch((caught) => caught)
    expect(describeStepFailure(error).usage?.costUsd).toBe(1)
  })
})
