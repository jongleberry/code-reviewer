import { describe, expect, it, vi } from 'vitest'

import type { LearningsClient, LearningSummary } from '../../learnings/client.mts'
import { LEARNINGS_SCHEMA, buildLearningsPrompt, readLearnings } from './learnings-read.mts'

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
    expect(failedModel.error).toContain('claude exited with 1')
    const unreadable = { ...client([summary('a')]), get: notFound }
    expect(
      await readLearnings({
        ...base,
        client: unreadable,
        exec: vi.fn(answer([{ id: 'a', why: 'y' }])),
      }),
    ).toMatchObject({ offered: 1, kept: [], error: 'HTTP 404' })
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
})
