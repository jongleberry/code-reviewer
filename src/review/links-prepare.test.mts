import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { conversation, fakeIo as prepareIo } from './prepare-fake-io.mts'
import { prepareReview } from './prepare.mts'
import type { LinkedLookup } from './links-query.mts'
import { prepareDependencies, prepareLinks } from './links-prepare.mts'
import type { PrepareIo } from './prepare-io.mts'
import type { StackFile } from './stack-file.mts'

const ARGS = { repo: 'acme/widgets', pr: 9, baseSha: 'b', headSha: 'h' }

function fakeIo(found: LinkedLookup['found'] = new Map(), problems: string[] = []) {
  const io = {
    self: { repo: 'acme/widgets', number: 9 },
    linked: vi.fn(async () => ({ found, problems })),
    commitMessages: vi.fn(async () => ['fix\n\nAfter #20 lands.\n']),
  }
  return { io, asIo: io as unknown as PrepareIo }
}

describe('prepareDependencies', () => {
  it('asks nothing when no reference is a precondition', async () => {
    const { io, asIo } = fakeIo()
    expect(
      await prepareDependencies(asIo, { ...ARGS, body: 'Fixes #1. See #2.', commits: [] }),
    ).toEqual({
      dependencies: [],
      problems: [],
    })
    expect(io.linked).not.toHaveBeenCalled()
  })

  it('names each reference with its state, kind and where it was named, from one lookup', async () => {
    const found = new Map([
      ['acme/widgets#12', { kind: 'pull' as const, state: 'open' as const, restricted: false }],
      ['acme/lib#3', { kind: 'issue' as const, state: 'closed' as const, restricted: false }],
    ])
    const { io, asIo } = fakeIo(found)
    const result = await prepareDependencies(asIo, {
      ...ARGS,
      body: 'Depends on #12 and acme/lib#3.',
      commits: ['feat\n\nRequires #12 and #20.'],
    })
    expect(io.linked).toHaveBeenCalledTimes(1)
    expect(result.dependencies).toEqual([
      { on: '#12', kind: 'pull', state: 'open', why: 'Named in the description.' },
      { on: 'acme/lib#3', kind: 'issue', state: 'closed', why: 'Named in the description.' },
      { on: '#20', kind: 'other', state: 'unknown', why: 'Named in a commit message.' },
    ])
  })

  it('keeps a reference whose state cannot be read, as unknown, with the lookup problem', async () => {
    const { asIo } = fakeIo(new Map(), ['Could not read acme/widgets#12: not found.'])
    const result = await prepareDependencies(asIo, { ...ARGS, body: 'Blocked by #12', commits: [] })
    expect(result.dependencies[0]?.state).toBe('unknown')
    expect(result.problems).toEqual(['Could not read acme/widgets#12: not found.'])
  })

  it('does not read a private repository named from a public one', async () => {
    const found = new Map([
      ['secret/repo#1', { kind: 'pull' as const, state: 'merged' as const, restricted: true }],
    ])
    const { asIo } = fakeIo(found)
    const result = await prepareDependencies(asIo, {
      ...ARGS,
      body: 'Depends on secret/repo#1',
      commits: [],
    })
    expect(result.dependencies[0]).toMatchObject({ on: 'secret/repo#1', state: 'unknown' })
    expect(result.problems).toEqual([
      'secret/repo#1 is in a private repository, so its state was not read.',
    ])
  })

  it('looks up at most ten references', async () => {
    const { io, asIo } = fakeIo()
    const body = Array.from({ length: 14 }, (_, at) => `depends on #${at + 20}`).join('\n')
    await prepareDependencies(asIo, { ...ARGS, body, commits: [] })
    expect(io.linked.mock.calls[0]).toHaveLength(1)
    const refs = (io.linked.mock.calls[0] as unknown as [unknown[]])[0]
    expect(refs).toHaveLength(10)
  })
})

describe('prepareLinks', () => {
  let out: string
  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'links-'))
  })
  afterEach(() => rmSync(out, { recursive: true, force: true }))
  const args = { ...ARGS, body: '', headlines: ['headline only'] }

  it.each([
    ['Orbit ', 'acme/Orbit', 'acme/Orbit#7', 'Orbit #7'],
    ['ghost ', undefined, '#7', undefined],
    ['Orbit ', null, undefined, undefined],
    ['', undefined, '#7', undefined],
  ] as const)('prepares %s#7 with lookup %s', async (prefix, repo, on, issue) => {
    const io = prepareIo()
    io.self = { repo: 'acme/widgets', number: 9 }
    const pull = conversation(null)
    pull.body = 'Depends on ' + prefix + '#7. See nova/tools#2.'
    io.conversation.mockResolvedValue(pull)
    io.repositories.mockResolvedValue({
      found: repo === undefined ? new Map() : new Map([['orbit', repo]]),
      problems: repo === null ? ['lookup failed'] : [],
    })
    const summary = await prepareReview(io, { out })
    if (prefix) {
      expect(io.repositories).toHaveBeenCalledTimes(1)
      expect(io.repositories).toHaveBeenCalledWith([
        'acme/' + prefix.trim(),
        'nova/' + prefix.trim(),
      ])
      const linked = io.linked.mock.calls.flatMap(([refs]) => refs)
      // A name the lookup cannot see is prose and stays local; a found or failed one does not.
      if (repo === undefined) expect(linked).toContainEqual({ repo: 'acme/widgets', number: 7 })
      else expect(linked).not.toContainEqual({ repo: 'acme/widgets', number: 7 })
    } else expect(io.repositories).not.toHaveBeenCalled()
    if (issue) {
      expect(summary.dependencyProblem).toContain(issue)
      expect(summary.dependencyProblem).not.toContain('acme/Orbit')
    } else expect(summary.dependencyProblem).toBeUndefined()
    if (repo === null) expect(summary.problems).toContain('lookup failed')
    if (on)
      expect(JSON.parse(readFileSync(join(out, 'dependencies.json'), 'utf8'))).toMatchObject([
        { on },
      ])
    else expect(summary.written).not.toContain('dependencies.json')
  })

  it('uses the explicit link destination and keeps coordinated local numbers local', async () => {
    const io = prepareIo()
    io.self = { repo: 'acme/widgets', number: 9 }
    const pull = conversation(null)
    pull.body =
      'Depends on both #7 and #8. Depends on [Orbit #3](https://github.com/nova/Orbit/pull/3).'
    io.conversation.mockResolvedValue(pull)
    const summary = await prepareReview(io, { out })
    expect(summary.dependencyProblem).toBeUndefined()
    expect(io.repositories).not.toHaveBeenCalled()
    expect(JSON.parse(readFileSync(join(out, 'dependencies.json'), 'utf8'))).toMatchObject([
      { on: '#7' },
      { on: '#8' },
      { on: 'nova/Orbit#3' },
    ])
  })

  it('does not decline a name whose fallback owner was beyond the probe limit', async () => {
    const io = prepareIo()
    const owners = Array.from({ length: 64 }, (_, i) => `team${i}/lib#1`).join(', ')
    const result = await prepareDependencies(io, {
      repo: io.self.repo,
      pr: io.self.number,
      body: `Depends on Orbit #8. See ${owners}`,
      commits: [],
    })
    expect(result).toEqual({ dependencies: [], problems: ['Repository lookup limit reached.'] })
  })

  it('keeps a repository alias that resolves back to the reviewed repository local', async () => {
    const io = prepareIo()
    io.repositories.mockResolvedValue({ found: new Map([['old', 'O/R']]), problems: [] })
    const result = await prepareDependencies(io, {
      repo: io.self.repo,
      pr: io.self.number,
      body: 'Depends on old #8',
      commits: [],
    })
    expect(result.dependencyProblem).toBeUndefined()
    expect(result.dependencies).toMatchObject([{ on: '#8' }])
  })

  it('writes nothing when there is nothing to depend on', async () => {
    const { asIo } = fakeIo()
    const written: string[] = []
    const result = await prepareLinks(asIo, out, (path) => void written.push(path), args)
    expect(result).toEqual({ written: [], problems: [] })
    expect(written).toEqual([])
  })

  it('reads full commit messages in a checkout, and writes the stack parents with what was named', async () => {
    const { io, asIo } = fakeIo()
    const stack = { members: [{ number: 3 }, { number: 9 }], index: 1 } as unknown as StackFile
    const result = await prepareLinks(
      asIo,
      out,
      (path, text) => {
        expect(path).toBe(join(out, 'dependencies.json'))
        expect(JSON.parse(text).map((entry: { on: string }) => entry.on)).toEqual(['#3', '#20'])
      },
      { ...args, tree: '/t', stack },
    )
    expect(io.commitMessages).toHaveBeenCalledWith('/t', 'b', 'h')
    expect(result.written).toEqual(['dependencies.json'])
  })

  it('falls back to the commit headlines, and says so, when git cannot give the messages', async () => {
    const { io, asIo } = fakeIo()
    io.commitMessages.mockRejectedValue(new Error('bad revision\nmore'))
    const result = await prepareLinks(asIo, out, () => undefined, {
      ...args,
      tree: '/t',
      headlines: ['Depends on #31'],
    })
    expect(result.written).toEqual(['dependencies.json'])
    expect(result.problems).toEqual([
      'Commit messages could not be read, so only their headlines were: bad revision',
    ])
    io.commitMessages.mockRejectedValue('plain')
    expect(
      (await prepareLinks(asIo, out, () => undefined, { ...args, tree: '/t' })).problems[0],
    ).toContain('plain')
  })

  it('uses the headlines without a checkout', async () => {
    const { io, asIo } = fakeIo()
    const result = await prepareLinks(
      asIo,
      out,
      (_path, text) => {
        expect(JSON.parse(text)[0].on).toBe('#31')
      },
      { ...args, headlines: ['Depends on #31'] },
    )
    expect(io.commitMessages).not.toHaveBeenCalled()
    expect(result.written).toEqual(['dependencies.json'])
    expect(() => readFileSync(join(out, 'dependencies.json'))).toThrow()
  })
})
