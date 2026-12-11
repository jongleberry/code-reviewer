import { describe, expect, it, vi } from 'vitest'

import { configuredLearnings, MAX_SEARCH_PAGES, type LearningsFetch } from './client.mts'

const CONFIG = { url: 'https://learn.example', tokenEnv: 'LEARN_TOKEN' }
const ENV = { LEARN_TOKEN: 'secret-token' }

const learning = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `title ${id}`,
  description: `about ${id}`,
  paths: ['/src/a.ts'],
  branch: null,
  ...extra,
})

const answer = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
})

describe('configuredLearnings', () => {
  it('is none when the machine config does not set learnings', () => {
    expect(configuredLearnings(undefined, ENV)).toBeUndefined()
  })

  it.each([
    ['unset', {}],
    ['empty', { LEARN_TOKEN: '' }],
  ])('stops with a configuration problem when the token variable is %s', (_name, env) => {
    expect(() => configuredLearnings(CONFIG, env)).toThrow(
      'learnings: LEARN_TOKEN is not set; set it to the learnings service token',
    )
  })
})

describe('the learnings client', () => {
  it('searches the default branch for the rooted changed paths and follows the cursor', async () => {
    const fetchJson = vi
      .fn<LearningsFetch>()
      .mockResolvedValueOnce(answer({ results: [learning('a')], nextCursor: 'c1' }))
      .mockResolvedValueOnce(
        answer({ results: [learning('b', { branch: 'x' })], nextCursor: null }),
      )
    const client = configuredLearnings(CONFIG, ENV, fetchJson)
    const found = await client?.search({ repository: 'acme/web', paths: ['src/a.ts', '/src/a.ts'] })
    expect(found?.map((entry) => [entry.id, entry.branch])).toEqual([
      ['a', null],
      ['b', 'x'],
    ])
    const [url, init] = fetchJson.mock.calls[0] as Parameters<LearningsFetch>
    expect(url).toBe('https://learn.example/v1/search')
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer secret-token')
    expect(JSON.parse(init.body as string)).toEqual({
      repository: 'acme/web',
      paths: ['/src/a.ts'],
      branches: [null],
      limit: 50,
      countUsage: false,
    })
    expect(JSON.parse(fetchJson.mock.calls[1]?.[1].body as string).cursor).toBe('c1')
  })

  it('stops after the last page it reads, even when the service has more', async () => {
    const fetchJson = vi.fn<LearningsFetch>(async () =>
      answer({ results: [learning('a')], nextCursor: 'more' }),
    )
    const found = await configuredLearnings(CONFIG, ENV, fetchJson)?.search({
      repository: 'acme/web',
      paths: ['a.ts'],
    })
    expect(fetchJson).toHaveBeenCalledTimes(MAX_SEARCH_PAGES)
    expect(found).toHaveLength(MAX_SEARCH_PAGES)
  })

  it('reads one learning by id with its text', async () => {
    const fetchJson = vi.fn<LearningsFetch>(async () =>
      answer({ ...learning('a/b'), markdown: '# Note' }),
    )
    const got = await configuredLearnings(CONFIG, ENV, fetchJson)?.get('a/b')
    expect(got?.markdown).toBe('# Note')
    expect(fetchJson.mock.calls[0]?.[0]).toBe('https://learn.example/v1/learnings/a%2Fb')
    expect(fetchJson.mock.calls[0]?.[1].method).toBe('GET')
  })

  it.each([
    [
      'an HTTP error, naming the route and never the token',
      answer({}, 503),
      'search',
      'POST /v1/search with HTTP 503',
    ],
    ['a search without results', answer({}), 'search', 'search without results'],
    [
      'a learning without its fields',
      answer({ results: [{ id: 'a' }] }),
      'search',
      'without id, title or description',
    ],
    ['a learning without its text', answer(learning('a')), 'get', 'learning a without its text'],
  ])('throws on %s', async (_name, response, call, message) => {
    const client = configuredLearnings(CONFIG, ENV, async () => response)
    const run =
      call === 'search' ? client?.search({ repository: 'acme/web', paths: [] }) : client?.get('a')
    const error = await run?.then(
      () => undefined,
      (caught: Error) => caught,
    )
    expect(error?.message).toContain(message)
    expect(error?.message).not.toContain('secret-token')
  })
})
