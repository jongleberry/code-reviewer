import { describe, expect, it, vi } from 'vitest'

import { lookupRepositories, type Linked } from './links-query.mts'
import { descriptionRepositories, prepareIssues } from './links-issues.mts'
import type { PrepareIo } from './prepare-io.mts'

const pull = (body: string, closing: object = { number: 4 }) =>
  ({ body, closingIssuesReferences: { nodes: [closing] } }) as never
const issue = (extra: Partial<Linked> = {}): Linked => ({
  kind: 'issue',
  state: 'open',
  restricted: false,
  title: 'Title',
  body: 'Body',
  ...extra,
})

function setup(found: Map<string, Linked> = new Map(), problems: string[] = []) {
  const linked = vi.fn(async (_refs: unknown) => ({ found, problems }))
  const write = vi.fn()
  const repositories = vi
    .fn<PrepareIo['repositories']>()
    .mockResolvedValue({ found: new Map(), problems: [] })
  const io = {
    repositories,
    linked,
    self: { repo: 'acme/widgets', number: 9 },
  } as unknown as PrepareIo
  return {
    repositories,
    linked,
    write,
    run: async (body: string, closing?: object) =>
      prepareIssues(
        io,
        '/out',
        write,
        pull(body, closing),
        await descriptionRepositories(io, body),
      ),
  }
}

describe('prepareIssues', () => {
  it('tells an issue it closes in another repository from a local one with that number', async () => {
    const { linked, run } = setup()
    const closing = { number: 5, repository: { nameWithOwner: 'lib/core' } }
    await run('Fixes Lib/Core#5, see #5', closing)
    expect(linked).toHaveBeenCalledWith([{ repo: 'acme/widgets', number: 5 }])
  })

  it.each([
    ['found', 'found', 'acme/orbit', null],
    ['found', 'absent', 'acme/orbit', null],
    ['found', 'failed', 'acme/orbit', null],
    ['absent', 'found', 'nova/orbit', null],
    ['absent', 'absent', 'acme/widgets', null],
    ['absent', 'failed', null, 'nova/orbit'],
    ['failed', 'found', null, 'acme/orbit'],
    ['failed', 'absent', null, 'acme/orbit'],
    ['failed', 'failed', null, 'acme/orbit'],
  ] as const)('resolves orbit with acme %s and nova %s', async (first, second, repo, failed) => {
    const { repositories, linked, run } = setup()
    const states = [first, second]
    const errors = states.flatMap((state, index) =>
      state === 'found'
        ? []
        : [{ type: state === 'absent' ? 'NOT_FOUND' : 'FORBIDDEN', path: [`r${index}`] }],
    )
    repositories.mockImplementation((names) =>
      lookupRepositories(
        async () =>
          JSON.stringify({
            data: {
              r0: first === 'found' ? { nameWithOwner: 'acme/orbit' } : null,
              r1: second === 'found' ? { nameWithOwner: 'nova/orbit' } : null,
            },
            errors,
          }),
        names,
      ),
    )
    const result = await run('orbit #7, nova/tools#2, see #5')
    expect(linked).toHaveBeenCalledWith([
      ...(repo ? [{ repo, number: 7 }] : []),
      { repo: 'nova/tools', number: 2 },
      { repo: 'acme/widgets', number: 5 },
    ])
    expect(result.problems).toEqual(failed ? [`Repository lookup failed for ${failed}.`] : [])
  })

  it.each([
    ['offline', vi.fn<() => Promise<string>>().mockRejectedValue(new Error('offline'))],
    ['invalid JSON', async (): Promise<string> => 'invalid'],
    ['missing alias', async (): Promise<string> => '{"data":{}}'],
    ['invalid name', async (): Promise<string> => '{"data":{"r0":{"nameWithOwner":42}}}'],
  ] as const)('reports %s without using the local issue', async (_, query) => {
    const { repositories, linked, run } = setup()
    repositories.mockImplementation((names) => lookupRepositories(query, names))
    const result = await run('orbit #7, Orbit #8')
    expect(result.problems).toEqual([expect.stringContaining('acme/orbit')])
    expect(linked).not.toHaveBeenCalled()
  })

  it('keeps partial results and reports only failed aliases alongside issue problems', async () => {
    const { repositories, linked, run } = setup(new Map(), ['issue unavailable'])
    const stdout = JSON.stringify({
      data: { r0: null, r1: { nameWithOwner: 'acme/comet' }, r2: null },
      errors: [
        { type: 'FORBIDDEN', path: ['r0'] },
        { type: 'NOT_FOUND', path: ['r2'] },
      ],
    })
    const query = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(Object.assign(new Error('partial'), { stdout }))
    repositories.mockImplementation((names) => lookupRepositories(query, names))
    const result = await run('orbit #7, Comet #8, background #10, see #5')
    expect(linked).toHaveBeenCalledWith([
      { repo: 'acme/comet', number: 8 },
      { repo: 'acme/widgets', number: 10 },
      { repo: 'acme/widgets', number: 5 },
    ])
    expect(result.problems).toEqual([
      'Repository lookup failed for acme/orbit.',
      'issue unavailable',
    ])
  })

  it('only fetches confirmed repository names and ordinary local references', async () => {
    const { repositories, linked, run } = setup()
    repositories.mockResolvedValue({
      problems: [],
      found: new Map([
        ['orbit', 'acme/orbit'],
        ['comet', 'nova/comet'],
      ]),
    })
    await run('Orbit #1, Comet #2, Mirage #3, see #5 and nova/tools#6')
    expect(repositories).toHaveBeenCalledWith([
      'acme/Orbit',
      'nova/Orbit',
      'acme/Comet',
      'nova/Comet',
      'acme/Mirage',
      'nova/Mirage',
    ])
    expect(linked).toHaveBeenCalledWith([
      { repo: 'acme/orbit', number: 1 },
      { repo: 'nova/comet', number: 2 },
      { repo: 'acme/widgets', number: 5 },
      { repo: 'nova/tools', number: 6 },
    ])
  })

  it('asks and writes nothing when the description refers to no other issue', async () => {
    const { linked, write, run } = setup()
    expect(await run('Fixes #4. Nothing else.')).toEqual({ issues: [], written: [], problems: [] })
    expect(linked).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('reads each referenced issue, in this repository or another, but not the closing ones', async () => {
    const found = new Map([
      ['acme/widgets#5', issue()],
      ['acme/lib#2', issue({ state: 'closed', title: 'Other', body: 'Other body' })],
    ])
    const { linked, write, run } = setup(found)
    const result = await run(
      'Fixes #4. See #5 and acme/lib#2, https://github.com/acme/lib/issues/2.',
    )
    expect(linked).toHaveBeenCalledTimes(1)
    expect(linked.mock.calls[0]?.[0]).toEqual([
      { repo: 'acme/widgets', number: 5 },
      { repo: 'acme/lib', number: 2 },
    ])
    expect(result.issues).toEqual([
      { ref: 'acme/widgets#5', state: 'open', title: 'Title', body: 'Body' },
      { ref: 'acme/lib#2', state: 'closed', title: 'Other', body: 'Other body' },
    ])
    expect(result.written).toEqual(['issues.json'])
    expect(write).toHaveBeenCalledWith('/out/issues.json', expect.stringContaining('acme/lib#2'))
  })

  it('bounds the number of issues and the size of each', async () => {
    const found = new Map([
      ['acme/widgets#10', issue({ title: 't'.repeat(500), body: 'b'.repeat(5000) })],
    ])
    const { linked, run } = setup(found)
    const result = await run(Array.from({ length: 12 }, (_, at) => `#${at + 10}`).join(' '))
    expect(linked.mock.calls[0]?.[0]).toHaveLength(8)
    expect(result.issues[0]?.title).toHaveLength(200)
    expect(result.issues[0]?.body).toHaveLength(1500)
    expect(result.issues[0]?.body.endsWith('…')).toBe(true)
  })

  it('leaves out pull requests, unreadable references and private repositories, and says why', async () => {
    const found = new Map<string, Linked>([
      ['acme/widgets#5', { kind: 'pull', state: 'open', restricted: false }],
      ['secret/repo#1', issue({ restricted: true })],
      ['acme/widgets#7', { kind: 'issue', state: 'open', restricted: false }],
    ])
    const { run } = setup(found, ['Could not read acme/widgets#6.'])
    const result = await run('#5 #6 secret/repo#1 #7')
    expect(result.issues).toEqual([{ ref: 'acme/widgets#7', state: 'open', title: '', body: '' }])
    expect(result.problems).toEqual([
      'Could not read acme/widgets#6.',
      'secret/repo#1 is in a private repository, so its text was not read.',
    ])
  })

  it('writes nothing when no referenced issue could be read', async () => {
    const { write, run } = setup(new Map(), ['Could not read acme/widgets#6.'])
    expect(await run('#6')).toEqual({
      issues: [],
      written: [],
      problems: ['Could not read acme/widgets#6.'],
    })
    expect(write).not.toHaveBeenCalled()
  })
})
