import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { parseEvalCases, type EvalCase } from './cases.mts'
import { defaultExec } from './exec.mts'
import { SHIPPED_RUN_TEXT } from '../run/shipped-run-text.mts'
import { runPillar } from './runner.mts'
import { runBlockLines } from './run-blocks.mts'
import { CONTEXT_DIR, prepareSnapshot } from './snapshot.mts'
import { buildVerifierPrompt } from './verifier-prompt.mts'
import { runVerifier } from './verifier-run.mts'

const DIR = fileURLToPath(new URL('../../../benchmarks/review', import.meta.url))
const RUN_CASE = /^(stack|merge|carried)-/u
const raw = JSON.parse(readFileSync(join(DIR, 'synthetic.json'), 'utf8')) as { id: string }[]
const cases = parseEvalCases(
  raw.filter((item) => RUN_CASE.test(item.id) || item.id === 'correctness-replaced-loop'),
  DIR,
)
const byId = (id: string): EvalCase => cases.find((item) => item.id === id) as EvalCase

const work = mkdtempSync(join(tmpdir(), 'run-blocks-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))
const stage = async (id: string) =>
  (await prepareSnapshot(byId(id), join(work, 'cache'), join(work, id), defaultExec)).dir

describe('run files in a fixture snapshot', () => {
  it.each([
    ['stack-later-member-fixes', '## Stack', '.review/stack/302/INDEX.md'],
    ['stack-later-member-unrelated', '## Stack', '.review/stack/302/INDEX.md'],
    ['merge-resolution-drops-side', '## Merge resolutions', '.review/merges/INDEX.md'],
    ['merge-resolution-keeps-one-side', '## Merge resolutions', '.review/merges/INDEX.md'],
    ['carried-own-line-interacts', '## Carried changes', '.review/carried.json'],
    ['carried-defect-only', '## Carried changes', '.review/carried.json'],
  ])('%s gets its block from the live builder', async (id, heading, path) => {
    const dir = await stage(id)
    const text = runBlockLines(dir, CONTEXT_DIR).join('\n')
    expect(text).toContain(heading)
    expect(text).toContain(path)
    const prompt = buildVerifierPrompt(
      'V',
      byId(id),
      [],
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      [text],
    )
    expect(prompt).toContain(heading)
    expect(readFileSync(join(dir, path), 'utf8').length).toBeGreaterThan(0)
  })

  it('adds nothing for a case without run files', async () => {
    const dir = await stage('correctness-replaced-loop')
    expect(runBlockLines(dir, CONTEXT_DIR)).toEqual([])
    expect(buildVerifierPrompt('V', byId('correctness-replaced-loop'), [])).not.toContain(
      '## Stack',
    )
  })

  it('puts the blocks in the verifier prompt of a run', async () => {
    const id = 'stack-later-member-fixes'
    const dir = await stage(id)
    let prompt = ''
    const exec = async (_cmd: string, args: readonly string[]) => {
      prompt = args.join('\n')
      return JSON.stringify({ structured_output: { summary: 's', findings: [] } })
    }
    await runVerifier(byId(id), dir, [], { verifierPrompt: 'V', model: 'm', maxTurns: 1 }, exec)
    expect(prompt).toContain('## Stack')
  })

  it('puts the blocks in the pillar prompt of a run', async () => {
    const id = 'merge-resolution-drops-side'
    const dir = await stage(id)
    let prompt = ''
    const exec = async (_cmd: string, args: readonly string[]) => {
      prompt = args.join('\n')
      return JSON.stringify({ structured_output: { findings: [] } })
    }
    await runPillar(
      byId(id),
      dir,
      {
        pillar: 'correctness',
        pillarPrompt: 'P',
        runText: SHIPPED_RUN_TEXT,
        model: 'm',
        maxTurns: 1,
      },
      exec,
    )
    expect(prompt).toContain('## Merge resolutions')
    expect(prompt).toContain('.review/merges/INDEX.md')
  })
})
