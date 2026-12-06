import { afterEach, describe, expect, it, vi } from 'vitest'

import { runReviewVerifierBenchCli } from './verifier-cli.mts'
import { VERIFIER_OUTPUT_SCHEMA } from './verifier-run.mts'
import type { VerifierBenchDeps } from './verifier-snapshot.mts'

const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)

const caseJson = (id: string, roundsCheck?: object) => ({
  id,
  repo: 'acme/widgets',
  pr: 1,
  title: id,
  baseSha: SHA_A,
  headSha: SHA_B,
  kind: 'negative',
  reason: '',
  expected: [],
  ...(roundsCheck === undefined ? {} : { roundsCheck }),
})

const FINDING = { pillar: 'correctness', severity: 'low', title: 'T', body: 'B' }
const QUESTION = { question: 'Does invalidate clear the key?', paths: ['src/invalidate.mts'] }
const ANSWER = 'It deletes the entry (src/invalidate.mts:4).'

type Call = { kind: 'verifier' | 'follow-up'; prompt: string; schema: string }

/** A harness whose fake model answers each verifier call in order and every subagent with `ANSWER`. */
function harness(cases: object[], verifiers: object[]) {
  const store = new Map<string, string>([
    ['cases.json', JSON.stringify(cases)],
    ['refs/verifier.md', 'VERIFIER'],
    ['refs/follow-up.md', 'FOLLOW-UP text'],
    ['refs/pillars/_contract.md', 'CONTRACT'],
    ['refs/pillars/congruence.md', 'CONGRUENCE'],
    ...cases.map(
      (item) =>
        [
          `f/raw/correctness/${(item as { id: string }).id}.json`,
          JSON.stringify({ findings: [FINDING] }),
        ] as [string, string],
    ),
  ])
  const calls: Call[] = []
  let at = 0
  const deps: VerifierBenchDeps = {
    exec: async (command, args) => {
      if (command === 'git') return 'abc1234\n'
      if (args[0] === 'plugin') return '[]'
      const prompt = args[1] as string
      const schema = args[args.indexOf('--json-schema') + 1] as string
      const follow = prompt.startsWith('FOLLOW-UP')
      calls.push({ kind: follow ? 'follow-up' : 'verifier', prompt, schema })
      if (follow) return JSON.stringify({ structured_output: { answer: ANSWER } })
      return JSON.stringify({
        structured_output: verifiers[Math.min(at++, verifiers.length - 1)],
      })
    },
    readFile: (path) => {
      const text = store.get(path)
      if (text === undefined) throw new Error(`ENOENT ${path}`)
      return text
    },
    writeFile: (path, text) => void store.set(path, text),
    exists: (path) => store.has(path),
    log: () => undefined,
    prepare: async (item) => ({ dir: `/snap/${item.id}`, diff: '', body: '' }),
    stageRules: async () => 'digest',
  }
  const args = ['--cases', 'cases.json', '--findings-from', 'f', '--out', 'o', '--prompts', 'refs']
  return { deps, store, calls, args: [...args, '--no-rules', '--jobs', '1'] }
}

const kept = { summary: 's', findings: [{ ...FINDING, sources: [0] }] }
const dropped = { summary: 's', findings: [] }
const asking = { ...kept, followUps: [QUESTION] }
const raw = (store: Map<string, string>, id: string) =>
  JSON.parse(store.get(`o/raw/${id}.json`) as string)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('bench-verifier --follow-up-rounds', () => {
  it('makes the one call, with the prompt and schema it always had, when the flag is 0 or absent', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const check = { asks: true, paths: ['src/invalidate.mts'], outcome: 'kept' }
    const prompts: string[] = []
    for (const extra of [[], ['--follow-up-rounds', '0']]) {
      const h = harness([caseJson('c1', check)], [asking])
      await runReviewVerifierBenchCli([...h.args, ...extra], h.deps)
      expect(h.calls.map((call) => call.kind)).toEqual(['verifier'])
      const [call] = h.calls as [Call]
      expect(JSON.parse(call.schema)).toEqual(VERIFIER_OUTPUT_SCHEMA)
      expect(call.prompt).not.toContain('## Follow-ups')
      prompts.push(call.prompt)
      const saved = raw(h.store, 'c1')
      expect(saved.rounds).toBeUndefined()
      // The control arm grades only the planted finding's outcome.
      expect(saved.roundsGrade).toMatchObject({ rounds: 0, outcome: 'kept', outcomeOk: true })
      expect(saved.roundsGrade.asksOk).toBeUndefined()
      expect(h.store.get('o/summary.md')).toContain(
        'Follow-up rounds offered: 0 (control; asking is not graded).',
      )
    }
    expect(prompts[0]).toBe(prompts[1])
  })

  it('runs the live loop: offers followUps, answers the question in a subagent, asks again with the answer', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const check = { asks: true, paths: ['src/invalidate.mts'], outcome: 'dropped' }
    const h = harness([caseJson('c1', check)], [asking, dropped])
    await runReviewVerifierBenchCli([...h.args, '--follow-up-rounds', '1'], h.deps)
    expect(h.calls.map((call) => call.kind)).toEqual(['verifier', 'follow-up', 'verifier'])
    const [first, subagent, second] = h.calls as [Call, Call, Call]
    expect(first.prompt).toContain('You may ask up to 3 follow-up questions')
    expect(JSON.parse(first.schema).properties.followUps.maxItems).toBe(3)
    expect(subagent.prompt).toContain('FOLLOW-UP text')
    expect(subagent.prompt).toContain('"question": "Does invalidate clear the key?"')
    expect(second.prompt).toContain(ANSWER)
    expect(second.prompt).toContain('No follow-up round remains')
    expect(JSON.parse(second.schema).properties.followUps).toBeUndefined()
    const saved = raw(h.store, 'c1')
    expect(saved.rounds).toMatchObject({
      limit: 1,
      ran: 1,
      answers: [{ round: 1, ...QUESTION, answer: ANSWER }],
    })
    expect(saved.roundsGrade).toMatchObject({
      rounds: 1,
      asked: true,
      asksOk: true,
      pathsOk: true,
      outcome: 'dropped',
      outcomeOk: true,
      passed: true,
    })
    expect(saved.output.findings).toEqual([])
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain('Follow-up rounds offered: 1.')
    expect(markdown).toContain('Asked as expected: 1 of 1.')
    expect(markdown).toContain('Expected paths asked: 1 of 1.')
    expect(markdown).toContain('Rounds checks passed: 1 of 1.')
  })

  it('grades a verifier that never asks, and a case that expects no question', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(
      [caseJson('silent', { asks: true }), caseJson('full', { asks: false, outcome: 'kept' })],
      [kept],
    )
    await runReviewVerifierBenchCli([...h.args, '--follow-up-rounds', '2'], h.deps)
    expect(h.calls.map((call) => call.kind)).toEqual(['verifier', 'verifier'])
    expect(raw(h.store, 'silent').roundsGrade).toMatchObject({ asked: false, passed: false })
    expect(raw(h.store, 'full').roundsGrade).toMatchObject({ asked: false, passed: true })
    expect(h.store.get('o/summary.md')).toContain('Rounds checks passed: 1 of 2.')
  })

  it('records the rounds arm apart from the ordinary verifier row', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const check = { asks: true, paths: ['src/invalidate.mts'], outcome: 'dropped' }
    const h = harness([caseJson('c1', check), caseJson('plain')], [asking, dropped, dropped])
    await runReviewVerifierBenchCli(
      [...h.args, '--follow-up-rounds', '1', '--record', 'r.json'],
      h.deps,
    )
    const saved = JSON.parse(h.store.get('r.json') as string).cases
    expect(Object.keys(saved.c1)).toEqual(['follow-up-rounds', 'verifier'])
    expect(Object.keys(saved.c1.verifier)).toEqual(['no-rules-follow-up-rounds:1'])
    expect(saved.c1['follow-up-rounds']['no-rules-follow-up-rounds:1']).toMatchObject({
      passed: 1,
      total: 1,
    })
    // A case with no roundsCheck is still in the rounds arm of the verifier step, never the ordinary arm.
    expect(Object.keys(saved.plain)).toEqual(['verifier'])
    expect(Object.keys(saved.plain.verifier)).toEqual(['no-rules-follow-up-rounds:1'])
  })

  it('records the control arm on the ordinary verifier row and its checks under follow-up-rounds:0', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness([caseJson('c1', { asks: true, outcome: 'dropped' })], [kept])
    await runReviewVerifierBenchCli([...h.args, '--record', 'r.json'], h.deps)
    const saved = JSON.parse(h.store.get('r.json') as string).cases
    expect(Object.keys(saved.c1.verifier)).toEqual(['no-rules'])
    expect(saved.c1['follow-up-rounds']).toMatchObject({
      'no-rules-follow-up-rounds:0': { passed: 0, total: 1 },
    })
  })

  it('does not record results that mix rounds arms', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const logs: string[] = []
    const h = harness([caseJson('a'), caseJson('b')], [kept])
    h.deps.log = (line) => void logs.push(line)
    await runReviewVerifierBenchCli([...h.args, '--case', 'a', '--follow-up-rounds', '1'], h.deps)
    const two = JSON.parse(h.store.get('o/raw/a.json') as string)
    h.store.set('o/raw/b.json', JSON.stringify({ ...two, rounds: undefined }))
    await runReviewVerifierBenchCli([...h.args, '--score-only', '--record', 'r.json'], h.deps)
    expect(logs).toContain('record: skipped verifier, the saved results mix follow-up rounds')
    expect(h.store.has('r.json')).toBe(false)
  })

  it('stops before any call on a roundsCheck naming a planted finding that is not there', async () => {
    const check = { outcomes: [{ finding: 1, outcome: 'dropped' }] }
    const h = harness([caseJson('c1', check)], [kept])
    const message = 'c1: roundsCheck names planted finding 1, but the planted findings file has 1.'
    await expect(runReviewVerifierBenchCli(h.args, h.deps)).rejects.toThrow(message)
    expect(h.calls).toEqual([])
    expect(h.store.has('o/raw/c1.json')).toBe(false)
  })

  it('scores a saved run from the findings it was given, not from the findings file as it is now', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const check = { outcomes: [{ finding: 1, outcome: 'dropped' }] }
    const h = harness([caseJson('c1', check)], [kept])
    h.store.set('f/raw/correctness/c1.json', JSON.stringify({ findings: [FINDING, FINDING] }))
    await runReviewVerifierBenchCli(h.args, h.deps)
    h.store.set('f/raw/correctness/c1.json', JSON.stringify({ findings: [FINDING] }))
    await runReviewVerifierBenchCli([...h.args, '--score-only'], h.deps)
    expect(h.store.get('o/summary.md')).toContain('Planted findings handled as expected: 1 of 1.')
  })

  it('refuses to score a saved run whose own input lacks the planted finding the case names', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness([caseJson('c1', { outcome: 'kept' })], [kept])
    await runReviewVerifierBenchCli(h.args, h.deps)
    const edited = caseJson('c1', { outcomes: [{ finding: 1, outcome: 'dropped' }] })
    h.store.set('cases.json', JSON.stringify([edited]))
    await expect(runReviewVerifierBenchCli([...h.args, '--score-only'], h.deps)).rejects.toThrow(
      'c1: roundsCheck names planted finding 1, but the planted findings file has 1.',
    )
  })

  it('does not check a case with no saved pillar findings, which the run skips', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness([caseJson('c1', { outcomes: [{ finding: 3, outcome: 'dropped' }] })], [kept])
    h.store.delete('f/raw/correctness/c1.json')
    await runReviewVerifierBenchCli(h.args, h.deps)
    h.store.set('f/raw/correctness/c1.json', JSON.stringify({ error: 'the pillar run failed' }))
    await runReviewVerifierBenchCli(h.args, h.deps)
    expect(h.calls).toEqual([])
  })

  it('stops before any call on a bad value, or with another harness', async () => {
    const h = harness([caseJson('c1')], [kept])
    await expect(
      runReviewVerifierBenchCli([...h.args, '--follow-up-rounds', '4'], h.deps),
    ).rejects.toThrow('--follow-up-rounds needs an integer from 0 to 3, got "4"')
    expect(h.calls).toEqual([])
  })
  it('grades a saved result against the case as it reads now, in the summary and the record', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness([caseJson('c1', { asks: true, outcome: 'kept' })], [kept])
    await runReviewVerifierBenchCli(h.args, h.deps)
    expect(h.store.get('o/summary.md')).toContain('Planted finding outcome as expected: 1 of 1.')
    h.store.set('cases.json', JSON.stringify([caseJson('c1', { asks: true, outcome: 'dropped' })]))
    await runReviewVerifierBenchCli([...h.args, '--score-only', '--record', 'r.json'], h.deps)
    expect(h.store.get('o/summary.md')).toContain('Planted finding outcome as expected: 0 of 1.')
    const saved = JSON.parse(h.store.get('r.json') as string).cases
    expect(saved.c1['follow-up-rounds']['no-rules-follow-up-rounds:0']).toMatchObject({ passed: 0 })
  })

  it('stops before any model call or file write when follow-up.md is missing', async () => {
    const h = harness([caseJson('c1', { asks: true })], [asking])
    h.store.delete('refs/follow-up.md')
    const before = new Set(h.store.keys())
    await expect(
      runReviewVerifierBenchCli([...h.args, '--follow-up-rounds', '1'], h.deps),
    ).rejects.toThrow('refs/follow-up.md')
    expect(h.calls).toEqual([])
    expect(new Set(h.store.keys())).toEqual(before)
  })

  it('scores saved results without reading follow-up.md, which only keys a resume', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness([caseJson('c1', { asks: true, outcome: 'dropped' })], [asking, dropped])
    const args = [...h.args, '--follow-up-rounds', '1']
    await runReviewVerifierBenchCli(args, h.deps)
    const calls = h.calls.length
    h.store.delete('refs/follow-up.md')
    await runReviewVerifierBenchCli([...args, '--score-only'], h.deps)
    expect(h.calls).toHaveLength(calls)
    expect(h.store.get('o/summary.md')).toContain('Follow-up rounds offered: 1.')
  })

  it('runs a saved result again when the follow-up prompt changed', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const check = { asks: true, paths: ['src/invalidate.mts'], outcome: 'dropped' }
    const h = harness([caseJson('c1', check)], [asking, dropped, asking, dropped])
    const args = [...h.args, '--follow-up-rounds', '1']
    await runReviewVerifierBenchCli(args, h.deps)
    await runReviewVerifierBenchCli(args, h.deps)
    expect(h.calls).toHaveLength(3)
    h.store.set('refs/follow-up.md', 'FOLLOW-UP text v2')
    await runReviewVerifierBenchCli(args, h.deps)
    expect(h.calls).toHaveLength(6)
    expect(h.calls[4]?.prompt).toContain('FOLLOW-UP text v2')
  })

  it('keeps the rules arm in the arm of the recorded checks', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const check = { asks: true, outcome: 'dropped' }
    const h = harness([caseJson('c1', check)], [asking, dropped])
    const base = [
      '--cases',
      'cases.json',
      '--findings-from',
      'f',
      '--prompts',
      'refs',
      '--jobs',
      '1',
    ]
    const rounds = ['--follow-up-rounds', '1', '--record', 'r.json']
    await runReviewVerifierBenchCli([...base, '--out', 'o1', '--no-rules', ...rounds], h.deps)
    await runReviewVerifierBenchCli([...base, '--out', 'o2', ...rounds], h.deps)
    const saved = JSON.parse(h.store.get('r.json') as string).cases.c1['follow-up-rounds']
    expect(Object.keys(saved)).toEqual([
      'no-rules-follow-up-rounds:1',
      'with-skills-follow-up-rounds:1',
    ])
  })

  it('reports each rounds limit apart when one directory mixes them', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    const h = harness(
      [caseJson('a', { asks: true }), caseJson('b', { asks: false, outcome: 'kept' })],
      [asking, dropped],
    )
    await runReviewVerifierBenchCli([...h.args, '--case', 'a', '--follow-up-rounds', '1'], h.deps)
    await runReviewVerifierBenchCli([...h.args, '--case', 'b'], h.deps)
    out.mockClear()
    await runReviewVerifierBenchCli([...h.args, '--score-only'], h.deps)
    const markdown = h.store.get('o/summary.md') as string
    expect(markdown).toContain('Follow-up rounds offered: 0 (control; asking is not graded).')
    expect(markdown).toContain('Follow-up rounds offered: 1.')
    expect(markdown).toContain('Asked as expected: 1 of 1.')
  })
})
