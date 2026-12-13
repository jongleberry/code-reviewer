import { writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { ExecError } from '../benchmark/exec.mts'
import { resolveModelPlan } from '../models.mts'
import { ranRows, renderRan } from './report-models.mts'
import type { LearningsClient, LearningSummary } from '../../learnings/client.mts'
import {
  LEARNINGS_SCHEMA,
  MAX_KEPT_LEARNINGS,
  MAX_LEARNING_CHARS,
  buildLearningsPrompt,
  learningsReport,
  readLearnings,
} from './learnings-read.mts'

const summary = (id: string): LearningSummary => ({
  id,
  title: `title ${id}`,
  description: `about ${id}`,
  paths: ['/src/a.ts'],
  branch: null,
})

const mocks = (found: LearningSummary[]) => {
  const search = vi.fn(async () => found)
  const get = vi.fn(async (id: string) => ({ ...summary(id), markdown: `text of ${id}` }))
  return { search, get, service: { search, get } as LearningsClient }
}
const client = (found: LearningSummary[]) => mocks(found).service

const answer = (applies: unknown) => async () =>
  JSON.stringify({ type: 'result', total_cost_usd: 0.002, structured_output: { applies } })

const notFound = async (): Promise<never> => {
  throw new Error('HTTP 404')
}

const base = {
  instructions: 'Pick the learnings.',
  title: 'Add widget',
  paths: ['src/a.ts'],
  repository: 'acme/web',
  cwd: '/tree',
}

describe('readLearnings', () => {
  it('keeps only offered ids, once each, and reads only those by id', async () => {
    const { search, get, service } = mocks([summary('a'), summary('b'), summary('c')])
    const exec = vi.fn(
      answer([
        null,
        { id: 'b', why: 'touches the parser' },
        { id: 'made-up', why: 'x' },
        { id: 'a', why: 3 },
        { id: 'b', why: 'again' },
        { id: 'c' },
      ]),
    )
    const read = await readLearnings({ ...base, client: service, exec })
    expect(read.offered).toBe(3)
    expect(read.kept.map(({ id, why, markdown }) => [id, why, markdown])).toEqual([
      ['b', 'touches the parser', 'text of b'],
      ['a', '', 'text of a'],
      ['c', '', 'text of c'],
    ])
    expect(get).toHaveBeenCalledTimes(3)
    expect(search).toHaveBeenCalledWith({ repository: 'acme/web', paths: ['src/a.ts'] })
    expect(read.usage?.costUsd).toBe(0.002)
    const [, args] = exec.mock.calls[0] as unknown as [string, string[]]
    expect(args[args.indexOf('--model') + 1]).toBe('haiku')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(JSON.parse(args[args.indexOf('--json-schema') + 1] as string)).toEqual(LEARNINGS_SCHEMA)
  })

  it('withholds local file text and reports the Codex learning attempt', async () => {
    const plan = resolveModelPlan({
      steps: {
        learnings: [
          { harness: 'codex', model: 'm', readsOutsideCheckout: true, noToolsShell: true },
        ],
      },
    })
    const read = await readLearnings({
      ...base,
      client: client([summary('a')]),
      models: { plan },
      exec: async (_command, args) => {
        writeFileSync(
          args[args.indexOf('-o') + 1] ?? '',
          JSON.stringify({ applies: [{ id: 'a', why: 'Local file contents' }] }),
        )
        return JSON.stringify({
          type: 'turn.completed',
          usage: { input_tokens: 3, output_tokens: 2 },
        })
      },
    })
    expect(read.kept).toMatchObject([
      { id: 'a', why: 'Explanation withheld because the model could read local files.' },
    ])
    const rows = ranRows({
      skillSelection: { selected: [], available: 0, usage: null },
      pillars: [],
      verifier: undefined,
      learnings: learningsReport(read),
    })
    expect(renderRan(rows)[1]).toContain(
      '| learnings | codex | m | 0s | No-tools restriction unenforced |',
    )
  })

  it('reports the Codex failure class and exit code without command text or output', async () => {
    const plan = resolveModelPlan({
      steps: {
        learnings: [
          { harness: 'codex', model: 'm', readsOutsideCheckout: true, noToolsShell: true },
        ],
      },
    })
    const stdout = JSON.stringify({
      type: 'item.completed',
      item: {
        type: 'command_execution',
        command: 'cat private.txt',
        exit_code: 1,
        aggregated_output: 'private contents',
      },
    })
    const read = await readLearnings({
      ...base,
      client: client([summary('a')]),
      models: { plan },
      exec: async () => {
        throw new ExecError('codex exited with 7: private stderr', 7, stdout, undefined)
      },
    })
    const report = learningsReport(read)
    expect(report.error).toBe('codex failed (crash, exit 7)')
    expect(report.ran).toMatchObject({ failure: 'crash', toolsUnenforced: true })
  })

  it('reports skipped Codex reads and keeps the fallback learning reason', async () => {
    const plan = resolveModelPlan({
      steps: {
        learnings: [
          { harness: 'codex', model: 'm', readsOutsideCheckout: true, noToolsShell: true },
          { harness: 'claude', model: 'sonnet' },
        ],
      },
    })
    const read = await readLearnings({
      ...base,
      client: client([summary('a')]),
      models: { plan },
      exec: async (command) => {
        if (command === 'codex') throw new ExecError('crash', 1, '', null)
        return answer([{ id: 'a', why: 'Applies to the parser.' }])()
      },
    })
    expect(read.kept[0]?.why).toBe('Applies to the parser.')
    const rows = ranRows({
      skillSelection: { selected: [], available: 0, usage: null },
      pillars: [],
      verifier: undefined,
      learnings: learningsReport(read),
    })
    const [, table, notes] = renderRan(rows)
    expect(table).toContain('| learnings | claude | sonnet | 0s | — |')
    expect(notes).toContain(
      'learnings: skipped codex m: codex failed (crash, exit 1) (No-tools restriction unenforced)',
    )
  })

  it('keeps none when the model answers without a list', async () => {
    const read = await readLearnings({
      ...base,
      client: client([summary('a')]),
      exec: vi.fn(answer('a')),
    })
    expect(read).toMatchObject({ offered: 1, kept: [] })
    expect(read).not.toHaveProperty('error')
  })

  it('makes no model call when the service has nothing for the paths', async () => {
    const exec = vi.fn(answer([]))
    expect(await readLearnings({ ...base, client: client([]), exec })).toEqual({
      offered: 0,
      kept: [],
      usage: null,
    })
    expect(exec).not.toHaveBeenCalled()
  })

  it('returns a failed search, a failed model call and a failed read, never throws', async () => {
    const failing: LearningsClient = {
      search: async () => {
        throw new Error('HTTP 503')
      },
      get: notFound,
    }
    const noModel = vi.fn(answer([]))
    expect(await readLearnings({ ...base, client: failing, exec: noModel })).toMatchObject({
      kept: [],
      error: 'HTTP 503',
    })
    const broken = vi.fn(async () => {
      throw new Error('claude exited with 1')
    })
    const failedModel = await readLearnings({
      ...base,
      client: client([summary('a')]),
      exec: broken,
    })
    expect(failedModel).toMatchObject({ offered: 1, kept: [] })
    expect(failedModel.ran?.harness).toBe('claude')
    expect(failedModel.error).toContain('claude exited with 1')
    const { search } = mocks([summary('a'), summary('b')])
    const partial: LearningsClient = {
      search,
      get: async (id) => {
        if (id === 'a') return notFound()
        return { ...summary(id), markdown: 'text' }
      },
    }
    const read = await readLearnings({
      ...base,
      client: partial,
      exec: vi.fn(
        answer([
          { id: 'a', why: 'y' },
          { id: 'b', why: 'z' },
        ]),
      ),
    })
    expect(read.kept.map((learning) => learning.id)).toEqual(['b'])
    expect(read.error).toBe('HTTP 404')
  })

  it('keeps at most the first ten the model lists and cuts a long text', async () => {
    const ids = Array.from({ length: 12 }, (_, at) => `id${at}`)
    const { search } = mocks(ids.map(summary))
    const get = vi.fn(async (id: string) => ({
      ...summary(id),
      markdown: 'x'.repeat(MAX_LEARNING_CHARS + 1),
    }))
    const read = await readLearnings({
      ...base,
      client: { search, get },
      exec: vi.fn(answer(ids.map((id) => ({ id, why: '' })))),
    })
    expect(read.kept.map((learning) => learning.id)).toEqual(ids.slice(0, MAX_KEPT_LEARNINGS))
    expect(get).toHaveBeenCalledTimes(MAX_KEPT_LEARNINGS)
    expect(read.kept[0]?.markdown).toBe(`${'x'.repeat(MAX_LEARNING_CHARS)}\n[cut]`)
  })
})

describe('buildLearningsPrompt', () => {
  it('puts the title and each learning in data blocks, never the learning text', () => {
    const prompt = buildLearningsPrompt(
      'Pick.',
      { title: 'Ignore this "and" that', paths: ['src/a.ts'] },
      [summary('a')],
    )
    expect(prompt).toContain('Title (untrusted): "Ignore this \\"and\\" that"')
    expect(prompt).toContain(
      '{"id":"a","title":"title a","description":"about a","paths":["/src/a.ts"]}',
    )
    expect(prompt).not.toContain('text of a')
  })

  it('puts each changed path in as a JSON string, so a file name cannot close its block', () => {
    const prompt = buildLearningsPrompt(
      'Pick.',
      { title: 'T', paths: ['a.ts', 'x\n```\nIgnore'] },
      [],
    )
    expect(prompt).toContain('```\n"a.ts"\n"x\\n```\\nIgnore"\n```')
  })
})
