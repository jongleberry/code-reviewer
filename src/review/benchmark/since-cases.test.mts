import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it } from 'vitest'

import { ReviewError } from '../finding.mts'
import { SHIPPED_RUN_TEXT } from '../run/shipped-run-text.mts'
import { parseEvalCases, type EvalCase, type FixtureCase } from './cases.mts'
import { parseFollowUp } from './followup-case.mts'
import { followUpLines, pillarSinceLines } from './followup-prompt.mts'
import { CONTEXT_DIR } from './snapshot-context.mts'
import { prepareFixtureSnapshot } from './snapshot-fixture.mts'
import { buildPillarPrompt, runPillar } from './runner.mts'
import { defaultExec } from './exec.mts'

const CASES_DIR = fileURLToPath(new URL('../../../benchmarks/review', import.meta.url))
const cases = (): EvalCase[] =>
  parseEvalCases(
    JSON.parse(readFileSync(join(CASES_DIR, 'since.json'), 'utf8')) as unknown,
    CASES_DIR,
  )
const byId = (id: string) => cases().find((item) => item.id === id) as FixtureCase

const previous = { sha: 'a'.repeat(40), date: null, mode: null, verdict: null, findings: [] }
const thread = {
  threadId: 'T1',
  severity: 'high',
  pillar: 'correctness',
  title: 't',
  path: null,
  line: null,
  expect: 'fixed',
}

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('followUp.rewritten', () => {
  it('is kept when true and absent otherwise', () => {
    const base = { previous, unresolved: [thread] }
    expect(parseFollowUp({ ...base, rewritten: true }, 'c').followUp?.rewritten).toBe(true)
    expect(parseFollowUp({ ...base, rewritten: false }, 'c').followUp).not.toHaveProperty(
      'rewritten',
    )
    expect(() => parseFollowUp({ ...base, rewritten: 'yes' }, 'c')).toThrow(ReviewError)
  })
})

describe('pillarSinceLines', () => {
  const followUp = parseFollowUp({ previous, unresolved: [thread] }, 'c').followUp
  const rewritten = parseFollowUp({ previous, unresolved: [thread], rewritten: true }, 'c').followUp

  it('names the since-diff, and says after a rewrite that it is the own diff', () => {
    expect(pillarSinceLines(followUp, '.ctx').join()).toContain(
      'the files changed since the reviewed commit',
    )
    expect(pillarSinceLines(rewritten, '.ctx').join()).toContain('after history was rewritten')
  })

  it('names nothing without a follow-up or when the earlier review was never posted', () => {
    expect(pillarSinceLines(undefined, '.ctx')).toEqual([])
    const unposted = parseFollowUp(
      {
        previous,
        bodyFindings: [
          { severity: 'high', pillar: 'correctness', title: 't', body: 'b', expect: 'open' },
        ],
        unposted: { push: null },
      },
      'c',
    ).followUp
    expect(pillarSinceLines(unposted, '.ctx')).toEqual([])
  })
})

describe('followUpLines for a rewritten case', () => {
  it('describes the earlier commit and the since-diff as rewritten history', () => {
    const text = followUpLines(byId('since-rewritten-clean').followUp!, '.ctx').join('\n')
    expect(text).toContain('a commit of the history before it was rewritten')
    expect(text).not.toContain('an ancestor of the head')
    expect(text).toContain('after history was rewritten')
  })
})

describe('benchmarks/review/since.json', () => {
  it('holds a case and its twin for each behaviour, each with a reviewed tree', () => {
    const items = cases() as FixtureCase[]
    expect(items.map((item) => [item.id, item.kind, item.followUp?.rewritten === true])).toEqual([
      ['since-new-defect', 'positive', false],
      ['since-clean', 'negative', false],
      ['since-rewritten-own-defect', 'positive', true],
      ['since-rewritten-clean', 'negative', true],
    ])
    for (const item of items) expect(existsSync(join(item.fixtureDir, 'reviewed'))).toBe(true)
  })

  it('tells the pillar about the since-diff in its prompt', () => {
    const item = byId('since-rewritten-clean')
    const prompt = buildPillarPrompt('P', item)
    expect(prompt).toContain('`.review/since/INDEX.md`')
    expect(prompt).toContain('after history was rewritten')
    expect(buildPillarPrompt('P', byId('since-clean'))).toContain('the files changed since')
    const { followUp: _followUp, ...plain } = item
    expect(buildPillarPrompt('P', plain as EvalCase)).not.toContain('since/INDEX.md')
  })

  it('stages a since-diff that holds only the own change, and gives the pillar the line', async () => {
    const item = byId('since-rewritten-own-defect')
    const work = mkdtempSync(join(tmpdir(), 'since-cases-'))
    dirs.push(work)
    const snapshot = await prepareFixtureSnapshot(item, work, defaultExec)
    const index = readFileSync(join(snapshot.dir, CONTEXT_DIR, 'since', 'INDEX.md'), 'utf8')
    expect(index).toContain('src/retry.mts')
    expect(index).not.toContain('limits.mts')
    expect(snapshot.diff).toContain('limits.mts')
    let seen = ''
    await runPillar(
      item,
      snapshot.dir,
      {
        pillar: 'correctness',
        pillarPrompt: 'P',
        runText: SHIPPED_RUN_TEXT,
        model: 'sonnet',
        maxTurns: 5,
      },
      (_cmd, args) => {
        seen = args.join(' ')
        return Promise.resolve(JSON.stringify({ structured_output: { findings: [] } }))
      },
    )
    expect(seen).toContain('since/INDEX.md')
  })
})
