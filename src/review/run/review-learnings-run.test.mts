import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import {
  configuredLearnings,
  type LearningsClient,
  type LearningsFetch,
} from '../../learnings/client.mts'
import type { Exec } from '../benchmark/exec.mts'
import type { ReviewPlan } from '../plan.mts'
import { runReview, type ReviewSteps } from './review.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
const PLAN: ReviewPlan = {
  upToDate: false,
  mode: 'full',
  effort: 'high',
  sinceSha: null,
  pillars: [{ pillar: 'rules', model: 'sonnet' }],
  verifierModel: 'opus',
  skipped: [],
  reasons: [],
}
const BLOCKING = {
  pillar: 'rules',
  severity: 'blocking',
  title: 'Cache `key-${id}` never rebuilt',
  body: 'The cache is read before it is built.',
  path: 'a.ts',
  line: 1,
}
const SERVICE: LearningsClient = {
  write: async () => 'saved',
  search: async () => [
    {
      id: 'L1',
      title: 'Cache',
      description: 'd',
      paths: ['/other', '/folder/', '/**/*.ts'],
      branch: null,
    },
  ],
  get: async (id) => ({
    id,
    title: 'Cache',
    description: 'd',
    paths: ['/other', '/folder/', '/**/*.ts'],
    branch: null,
    markdown: 'The cache is rebuilt on start.',
  }),
}
const result = (structured: unknown) =>
  JSON.stringify({ type: 'result', total_cost_usd: 0, num_turns: 1, structured_output: structured })

async function run(
  learnings: LearningsClient | undefined,
  extra: object = {},
  headSha = 'd'.repeat(40),
) {
  const out = mkdtempSync(join(tmpdir(), 'review-learnings-'))
  dirs.push(out)
  const verifier: string[] = []
  const schemas: string[] = []
  const exec: Exec = async (command, args) => {
    if (command === 'git') return 'a.ts\0'
    const prompt = args[1] as string
    if (prompt.includes('LEARNINGS prompt text'))
      return result({ applies: [{ id: 'L1', why: 'a.ts reads the cache' }] })
    if (args[args.indexOf('--tools') + 1] === '') return result({ skills: [] })
    if (prompt.includes('VERIFIER prompt text')) {
      verifier.push(prompt)
      schemas.push(args[args.indexOf('--json-schema') + 1] as string)
      return result({
        summary: 's',
        pullRequestSummary: 'p',
        findings: [],
        dropped: [{ index: 0, reason: 'The cache is rebuilt on start.' }],
        learningUses: [{ id: 'L1', inputs: [0] }],
        ...extra,
      })
    }
    return result({ findings: [BLOCKING] })
  }
  const steps = {
    claim: async () => ({ claimed: true }),
    prepare: async () => {
      mkdirSync(join(out, 'diff'), { recursive: true })
      writeFileSync(join(out, 'diff', 'INDEX.md'), '- a.ts')
      writeFileSync(join(out, 'diff.patch'), 'diff --git a/a.ts b/a.ts\n+x\n')
      writeFileSync(join(out, 'context.json'), JSON.stringify({ title: 'T' }))
      return {
        headRefName: 'feature/cache',
        headSha: headSha,
        baseSha: 'c'.repeat(40),
        plan: PLAN,
      }
    },
    abort: async () => undefined,
    preview: async () => ({ verdict: 'Request Changes', reviews: [] }),
    plugins: async () => ({ enabled: [], installs: [] }),
    evidence: async () => ({ sources: [], readGuide: async () => '' }),
    rulePlugins: [],
    ...(learnings === undefined ? {} : { learnings }),
    exec,
    references: fixture('references'),
  } as unknown as ReviewSteps
  await runReview(steps, { repo: 'acme/widgets', pr: 4, out, tree: '/tree', jobs: 1 })
  return {
    out,
    prompt: verifier[0] as string,
    schema: schemas[0] as string,
    review: JSON.parse(readFileSync(join(out, 'review.json'), 'utf8')),
    report: JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')),
    rendered: readFileSync(join(out, 'report.md'), 'utf8'),
  }
}

describe('runReview with a learnings service', () => {
  it('gives the verifier the kept learning, and keeps a blocking finding it dropped for it', async () => {
    const { prompt, schema, review, report, rendered } = await run(SERVICE)
    expect(schema).toContain('learningProposals')
    expect(schema).toContain('learningUses')
    expect(report.learnings).toEqual({
      offered: 1,
      kept: [{ id: 'L1', title: 'Cache', why: 'a.ts reads the cache' }],
      usage: expect.anything(),
      model: 'haiku',
      ran: { harness: 'claude', model: 'haiku', waitedMs: 0 },
    })
    expect(rendered).toContain('| learnings | claude | haiku | 0s | — |')
    expect(report.usageByModel.map((step: { name: string }) => step.name)).toContain('learnings')
    expect(rendered).toContain('Learnings: 1 of 1 kept: Cache (a.ts reads the cache).')
    expect(rendered).toContain(', learnings $')
    expect(prompt).toContain('## Learnings')
    expect(prompt).toContain('The cache is rebuilt on start.')
    expect(review.findings).toEqual([
      expect.objectContaining({ title: 'Cache `key-${id}` never rebuilt' }),
    ])
    expect(review.flags).toEqual([
      expect.objectContaining({ kind: 'learning-dispute', action: 'notify', where: 'a.ts:1' }),
    ])
  })

  it('sends no learnings block and keeps the verifier decision without a service', async () => {
    const { prompt, schema, review, report, rendered } = await run(undefined)
    expect(schema).not.toContain('learningUses')
    expect(report).not.toHaveProperty('learnings')
    expect(rendered).not.toContain('Learnings:')
    expect(prompt).not.toContain('## Learnings')
    expect(review.findings).toEqual([])
    expect(review).not.toHaveProperty('flags')
  })
})

const proof = { pr: 4, head: 'd'.repeat(40), path: 'a.ts' }
const stale = {
  ...proof,
  kind: 'stale',
  id: 'L1',
  change: 'contradicted',
}
const dropped = { ...proof, kind: 'false', index: 0 }
const missed = { ...proof, kind: 'missed', title: 'Missing cache key' }
const records = (out: string) => JSON.parse(readFileSync(join(out, 'learnings-write.json'), 'utf8'))

it('asks only the verifier for evidence and saves validated notes on the PR branch', async () => {
  const requests: string[] = []
  const fetchJson: LearningsFetch = async (url, init) => {
    requests.push(
      JSON.stringify({ url, method: init.method, note: JSON.parse(init.body as string) }),
    )
    return { ok: true, status: 201, json: async () => ({ learning: { id: 'saved' } }) }
  }
  const client = configuredLearnings(
    { url: 'https://learn.example', tokenEnv: 'TOKEN' },
    { TOKEN: 'fake' },
    fetchJson,
  )
  const { out, prompt, schema } = await run(
    { ...SERVICE, write: client?.write as LearningsClient['write'] },
    {
      learningUses: [],
      findings: [{ ...BLOCKING, title: missed.title, sources: [] }],
      learningProposals: [
        dropped,
        missed,
        stale,
        { ...stale, pr: 5 },
        { ...stale, head: 'other' },
        { ...stale, path: 'other.ts' },
        { ...stale, id: 'unknown' },
        { ...stale, change: 'All caches must expire.' },
        stale,
        null,
      ],
    },
  )
  expect(prompt).toContain('No rules, principles')
  expect(prompt).toContain('Exclude merges and duplicates')
  expect(prompt).toContain('empty sources')
  expect(prompt).toContain('contradicted or outdated')
  expect(prompt).toContain(proof.head)
  expect(schema).toContain('learningProposals')
  expect(requests.map((r) => JSON.parse(r))).toEqual(
    [
      'Cache `key-${id}` never rebuilt — The cache is rebuilt on start.',
      missed.title,
      'Learning L1 is contradicted',
    ].map((text) => ({
      url: 'https://learn.example/v1/learnings',
      method: 'POST',
      note: expect.objectContaining({
        repository: 'acme/widgets',
        branch: 'feature/cache',
        paths: ['/a.ts'],
        markdown: expect.stringContaining(text),
        source: expect.objectContaining({ pr: 4, commit: proof.head }),
      }),
    })),
  )
  expect(records(out).slice(3)).toEqual(Array(7).fill({ status: 'rejected' }))
})

it('rejects a restored blocking finding and records failed writes without interrupting review', async () => {
  const { out, review } = await run(
    {
      ...SERVICE,
      write: async () => {
        throw new Error('private failure')
      },
    },
    { learningProposals: [dropped, stale] },
  )
  expect(records(out)).toEqual([{ status: 'rejected' }, { status: 'write failed' }])
  expect(review.findings).toHaveLength(1)
})
it('rejects malformed proposal batches', async () => {
  const { out } = await run(
    { ...SERVICE, write: async () => 'unexpected' },
    { learningProposals: 'bad' },
  )
  expect(records(out)).toEqual([{ status: 'invalid batch' }])
})
it('ignores missing proposals and rejects claims that a pillar finding was missed', async () => {
  const service = { ...SERVICE, write: async () => 'unexpected' }
  expect(records((await run(service)).out)).toEqual([])
  const { out } = await run(service, {
    learningUses: [],
    findings: [{ ...BLOCKING, sources: [] }],
    learningProposals: [missed, { ...missed, title: BLOCKING.title }],
  })
  expect(records(out)).toEqual([{ status: 'rejected' }, { status: 'rejected' }])
})
it('accepts corrections for repository-wide notes', async () => {
  const { out } = await run(
    {
      ...SERVICE,
      get: async (id) => ({ ...(await SERVICE.get(id)), paths: ['/'] }),
      write: async () => 'corrected',
    },
    { learningProposals: [stale] },
  )
  expect(records(out)).toEqual([{ status: 'saved', id: 'corrected' }])
})
it('records a malformed service acknowledgement as a failed write', async () => {
  const client = configuredLearnings(
    { url: 'https://learn.example', tokenEnv: 'TOKEN' },
    { TOKEN: 'fake' },
    async () => ({ ok: true, status: 201, json: async () => ({}) }),
  )
  const { out } = await run(
    { ...SERVICE, write: client?.write as LearningsClient['write'] },
    { learningProposals: [stale] },
  )
  expect(records(out)).toEqual([{ status: 'write failed' }])
})

it('does not send a note that holds a possible secret and still sends a clean one', async () => {
  const sent: string[] = []
  const { out, review } = await run(
    {
      ...SERVICE,
      write: async (note) => {
        sent.push(note.markdown)
        return 'saved'
      },
    },
    {
      learningUses: [],
      findings: [
        {
          ...BLOCKING,
          title: missed.title,
          body: 'Leaks ghp_' + 'x'.repeat(36) + ' in the log.',
          sources: [],
        },
      ],
      learningProposals: [missed, stale],
    },
  )
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('Learning L1 is contradicted')
  expect(records(out)).toEqual([
    { status: 'rejected', reason: 'possible secret in title, description, markdown' },
    { status: 'saved', id: 'saved' },
  ])
  expect(JSON.stringify(records(out))).not.toContain('ghp_')
  expect(review.findings).toHaveLength(1)
})

it('sends a clean note whose evidence URL holds a high-entropy commit SHA', async () => {
  const head = 'f926addf0123456789abcdef9876543210fedcba'
  const sent: string[] = []
  const { out } = await run(
    {
      ...SERVICE,
      write: async (note) => {
        sent.push(note.markdown)
        return 'saved'
      },
    },
    { learningProposals: [{ ...stale, head }] },
    head,
  )
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain(head)
  expect(records(out)).toEqual([{ status: 'saved', id: 'saved' }])
})
