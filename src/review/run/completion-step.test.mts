import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { ExecError, type Exec } from '../benchmark/exec.mts'
import type { Pillar } from '../pillar-name.mts'
import { COVERAGE_PILLAR } from '../coverage.mts'
import { NOT_CUT_OFF, runCompletion, type CompletionInput } from './completion-step.mts'
import type { CoverageReport } from './coverage-step.mts'
import { reviewedFiles } from './coverage-files.mts'
import { reportIncomplete } from './incomplete.mts'
import { SHIPPED_RUN_TEXT } from './shipped-run-text.mts'
import type { PillarResult } from './types.mts'

const fixture = fileURLToPath(new URL('./fixtures/coverage-pass', import.meta.url))
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const SOURCE_FILES = 8

const result = (pillar: string, over: Partial<PillarResult> = {}): PillarResult => ({
  pillar: pillar as Pillar,
  model: 'sonnet',
  skills: [],
  reads: [],
  findings: [],
  usage: null,
  failedAttempts: [],
  ran: { harness: 'claude', model: 'sonnet', waitedMs: 0 },
  ...over,
})

/** A pillar that never answered: its call timed out, so it read nothing. */
const timedOut = (pillar: string): PillarResult => {
  const { reads: _reads, ...rest } = result(pillar)
  return {
    ...rest,
    error: 'timed out',
    timedOut: ['claude failed (timeout)'],
    ran: { harness: 'claude', model: 'sonnet', waitedMs: 0, failure: 'timeout' },
  }
}

const tooLarge = (pillar: string, reads: string[] = []) =>
  result(pillar, {
    reads,
    searches: ['x'],
    friction: [{ kind: 'too-large', what: 'src/s3.py was cut' }],
  })

const noCoverage: CoverageReport = {
  ran: false,
  reason: 'switched off',
  covered: [],
  leftOut: [],
  failed: [],
  subagents: 0,
  costUsd: null,
}

const answer = (extra: object = {}) =>
  JSON.stringify({
    type: 'result',
    total_cost_usd: 0.1,
    num_turns: 1,
    structured_output: {
      findings: [{ severity: 'medium', title: 'late find', body: 'b', path: 'src/s3.py', line: 1 }],
      ...extra,
    },
  })

function setup(
  judged: PillarResult[],
  over: Partial<CompletionInput> = {},
  exec?: Exec,
  names: string[] = ['rules', 'design'],
) {
  const out = mkdtempSync(join(tmpdir(), 'completion-step-'))
  dirs.push(out)
  cpSync(fixture, out, { recursive: true })
  const prompts: string[] = []
  const run: Exec = async (command, args) => {
    prompts.push(args[1] as string)
    return exec === undefined ? answer() : exec(command, args, {})
  }
  const input: CompletionInput = {
    settings: { maxSubagents: 3, generatedPaths: [] },
    pillars: {
      pillars: names.map((pillar) => ({ pillar: pillar as Pillar, model: 'sonnet' as const })),
      tree: join(out, 'tree'),
      run: { out, sinceSha: null, hasRules: false },
      mode: 'full',
      jobs: 1,
      contract: 'CONTRACT',
      runText: SHIPPED_RUN_TEXT,
      readPillar: (pillar) => `${pillar} prompt text`,
      skills: [],
      exec: run,
    },
    results: judged,
    judged,
    coverage: noCoverage,
    ...over,
  }
  return { out, input, prompts }
}

/** The patch paths of every changed file of the fixture except the ones named. */
const patchesExcept = (out: string, ...skip: string[]) =>
  reviewedFiles(out, null)
    .filter((file) => !skip.includes(file.path))
    .map((file) => file.patch)

describe('runCompletion', () => {
  it('does nothing when no pillar was cut off', async () => {
    const judged = [result('rules'), result('design')]
    const { input, prompts } = setup(judged)
    const done = await runCompletion(input)
    expect(prompts).toEqual([])
    expect(done.report).toMatchObject({ ran: false, reason: NOT_CUT_OFF, unread: [] })
    expect(done.judged).toEqual(judged)
  })

  it("re-runs a pillar that timed out with its own prompt on the files it never read, and joins the findings to that pillar's result", async () => {
    const rules = result('rules')
    const { input, prompts } = setup([rules, timedOut('design')])
    const done = await runCompletion(input)
    expect(done.report).toMatchObject({
      ran: true,
      pillars: ['design'],
      subagents: 2,
      recovered: ['design'],
      unread: [],
      leftOut: [],
      failed: [],
    })
    expect(done.report.covered).toHaveLength(SOURCE_FILES)
    expect(prompts).toHaveLength(2)
    for (const prompt of prompts) {
      expect(prompt).toContain('design prompt text')
      expect(prompt).toContain('completion prompt text')
      expect(prompt).toContain('## Files to read')
    }
    const settled = done.judged[1]
    expect(settled?.pillar).toBe('design')
    expect(settled?.error).toBeUndefined()
    expect(settled?.findings.map((entry) => entry.pillar)).toEqual(['design', 'design'])
    expect(done.judged[0]).toBe(rules)
    expect(done.report.costUsd).toBeCloseTo(0.2)
    expect(reportIncomplete(done.judged, done.report).incomplete).toEqual({
      reasons: [],
      recovered: [{ pillar: 'design', kind: 'timeout', detail: 'claude failed (timeout)' }],
    })
  })

  it('gives a pillar that never answered every source file, though another pillar read them all', async () => {
    const { input, out } = setup([])
    const rules = result('rules', { reads: patchesExcept(out) })
    const judged = [rules, timedOut('design')]
    const done = await runCompletion({ ...input, results: judged, judged })
    expect(done.report).toMatchObject({ pillars: ['design'], recovered: ['design'] })
    expect(done.report.covered).toHaveLength(SOURCE_FILES)
  })

  it('scopes a pillar that only timed out to the patches it did not read', async () => {
    const { input, prompts, out } = setup([])
    const rules = result('rules', {
      reads: patchesExcept(out, 'src/s8.py'),
      timedOut: ['claude failed (timeout)'],
    })
    const done = await runCompletion({ ...input, results: [rules], judged: [rules] })
    expect(prompts).toHaveLength(1)
    expect(done.report).toMatchObject({ covered: ['src/s8.py'], recovered: ['rules'] })
  })

  it('adds the files a too-large or unfinished pillar did open, after the ones it did not, since a cut read counts as opened', async () => {
    const { input, prompts, out } = setup([])
    const read = patchesExcept(out, 'src/s8.py')
    const rules = tooLarge('rules', read)
    const done = await runCompletion({ ...input, results: [rules], judged: [rules] })
    expect(prompts).toHaveLength(2)
    expect(done.report.covered).toHaveLength(SOURCE_FILES)
    expect(done.report.recovered).toEqual(['rules'])
    const one = await runCompletion({
      ...input,
      settings: { maxSubagents: 1, generatedPaths: [] },
      results: [rules],
      judged: [rules],
    })
    // The file it never opened is first in line, so the cap leaves out only files it did open.
    expect(one.report.covered).toContain('src/s8.py')
    expect(one.report.leftOut).toHaveLength(SOURCE_FILES - 6)
    expect(one.report.recovered).toEqual([])
    expect(one.report.unread).toEqual(one.report.leftOut)
    const unfinished = result('rules', { reads: read, unfinished: ['skipped one'] })
    const again = await runCompletion({ ...input, results: [unfinished], judged: [unfinished] })
    expect(again.report.covered).toHaveLength(SOURCE_FILES)
  })

  it('gives a pillar whose harness records no reads every changed source file', async () => {
    const { input, prompts, out } = setup([])
    const unrecorded = tooLarge('rules', patchesExcept(out))
    unrecorded.ran = { harness: 'unrecorded', model: 'x', waitedMs: 0 }
    await runCompletion({ ...input, results: [unrecorded], judged: [unrecorded] })
    expect(prompts).toHaveLength(2)
  })

  it('respects the cap: files past it stay unread and the pillar is not recovered', async () => {
    const { input, prompts } = setup([timedOut('design')], {
      settings: { maxSubagents: 1, generatedPaths: [] },
    })
    const done = await runCompletion(input)
    expect(prompts).toHaveLength(1)
    expect(done.report.subagents).toBe(1)
    expect(done.report.recovered).toEqual([])
    expect(done.report.leftOut).toHaveLength(SOURCE_FILES - 6)
    expect(done.report.unread).toEqual(done.report.leftOut)
    // The reason stays, and the pillar's error stays: it did not answer in full.
    expect(done.judged[0]?.error).toBe('timed out')
    expect(reportIncomplete(done.judged, done.report).incomplete?.reasons).toHaveLength(1)
  })

  it('gives every cut-off pillar one subagent before any gets a second', async () => {
    const { input, prompts } = setup([timedOut('rules'), timedOut('design')], {
      settings: { maxSubagents: 2, generatedPaths: [] },
    })
    const done = await runCompletion(input)
    expect(prompts).toHaveLength(2)
    expect(prompts.filter((prompt) => prompt.includes('rules prompt text'))).toHaveLength(1)
    expect(prompts.filter((prompt) => prompt.includes('design prompt text'))).toHaveLength(1)
    expect(done.report.recovered).toEqual([])
    expect(done.report.pillars).toEqual(['rules', 'design'])
  })

  it('leaves a pillar the cap gave no run entirely unread', async () => {
    const judged = [timedOut('rules'), timedOut('design')]
    const { input, prompts } = setup(judged, { settings: { maxSubagents: 1, generatedPaths: [] } })
    const done = await runCompletion(input)
    expect(prompts).toHaveLength(1)
    expect(done.judged[1]).toBe(judged[1])
    expect(done.report.unread).toHaveLength(SOURCE_FILES)
  })

  it('keeps a pillar unrecovered when its completion run times out, and reports why', async () => {
    const { input } = setup([timedOut('design')], {}, async () =>
      Promise.reject(new ExecError('claude timed out', null, '', { killed: true })),
    )
    const done = await runCompletion(input)
    expect(done.report).toMatchObject({ ran: true, recovered: [] })
    expect(done.report.failed).toHaveLength(SOURCE_FILES)
    expect(done.report.unread).toHaveLength(SOURCE_FILES)
    expect(done.report.added).toEqual([
      expect.objectContaining({ pillar: 'design', kind: 'timeout' }),
      expect.objectContaining({ pillar: 'design', kind: 'timeout' }),
    ])
    expect(done.report.added[0]?.detail).toMatch(/^completion run: /u)
  })

  it('keeps a pillar unrecovered when a completion run reports a read too large again', async () => {
    const { input } = setup([timedOut('design')], {}, async () =>
      answer({ friction: [{ kind: 'too-large', what: 'src/s3.py was cut' }] }),
    )
    const done = await runCompletion(input)
    expect(done.report.recovered).toEqual([])
    expect(done.report.added).toHaveLength(2)
    // What it did read is still judged.
    expect(done.judged[0]?.findings).toHaveLength(2)
  })

  it('re-runs a pillar that said it did not review every patch, and keeps it unrecovered when the run says so again', async () => {
    const unfinished = result('rules', { unfinished: ['skipped the last three patches'] })
    const finished = await runCompletion(setup([unfinished]).input)
    expect(finished.report.recovered).toEqual(['rules'])
    const again = await runCompletion(
      setup([unfinished], {}, async () =>
        answer({ complete: false, incompleteReason: 'ran out of turns' }),
      ).input,
    )
    expect(again.report.recovered).toEqual([])
    expect(again.report.added).toEqual([
      expect.objectContaining({ pillar: 'rules', kind: 'unfinished' }),
      expect.objectContaining({ pillar: 'rules', kind: 'unfinished' }),
    ])
  })

  it('does not run and names the files when the pass is off or its cap is 0', async () => {
    const off = setup([timedOut('design')], { settings: undefined })
    const zero = setup([timedOut('design')], { settings: { maxSubagents: 0, generatedPaths: [] } })
    const offDone = await runCompletion(off.input)
    const zeroDone = await runCompletion(zero.input)
    expect(offDone.report).toMatchObject({ ran: false, reason: 'switched off' })
    expect(zeroDone.report).toMatchObject({ ran: false, reason: 'maxSubagents is 0' })
    expect(offDone.report.unread).toHaveLength(SOURCE_FILES)
    expect([...off.prompts, ...zero.prompts]).toEqual([])
  })

  it('has nothing to read when the cut-off pillar has no source file to read', async () => {
    const { input, prompts } = setup([timedOut('design')], {
      settings: { maxSubagents: 3, generatedPaths: ['src/**'] },
    })
    const done = await runCompletion(input)
    expect(prompts).toEqual([])
    expect(done.report).toMatchObject({
      ran: false,
      reason: 'no cut-off pillar had a source file to read',
      unread: [],
    })
  })

  it('leaves a cut-off step it cannot re-run, such as the coverage pass, to name its failed files', async () => {
    const coverage = { ...noCoverage, ran: true, failed: ['src/s1.py'], leftOut: ['src/s2.py'] }
    const { input, prompts } = setup([timedOut(COVERAGE_PILLAR)], { coverage })
    const done = await runCompletion(input)
    expect(prompts).toEqual([])
    expect(done.report.unread).toEqual(['src/s1.py', 'src/s2.py'])
    expect(done.report.recovered).toEqual([])
  })

  it('does not re-run a configured pillar whose run command is its whole prompt', async () => {
    const { input, prompts } = setup([timedOut('custom')], {}, undefined, ['custom'])
    const done = await runCompletion({
      ...input,
      pillars: { ...input.pillars, extra: [{ name: 'custom', source: { run: 'echo' } } as never] },
    })
    expect(prompts).toEqual([])
    expect(done.report.unread).toEqual([])
  })

  it('re-runs a configured pillar that has its own instructions, with the files after them', async () => {
    const { input, prompts } = setup([timedOut('custom')], {}, undefined, ['custom'])
    await runCompletion({
      ...input,
      pillars: {
        ...input.pillars,
        extra: [{ name: 'custom', source: { prompt: 'CUSTOM RULES' } } as never],
      },
    })
    expect(prompts[0]).toContain('CUSTOM RULES')
    expect(prompts[0]?.indexOf('CUSTOM RULES')).toBeLessThan(
      prompts[0]?.indexOf('## Files to read') as number,
    )
  })
})
