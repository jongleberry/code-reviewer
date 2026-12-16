import { describe, expect, it, vi } from 'vitest'

import { createGhPrepareIo } from './prepare-io.mts'

import { target, setup } from './__tests__/prepare-io-fixture.mts'

describe('createGhPrepareIo', () => {
  it('lists history subjects, dropping blanks and capping paths', async () => {
    const { io, git } = setup()
    git.mockResolvedValue('one\n\n  \ntwo\n')
    const paths = Array.from({ length: 60 }, (_, i) => `f${i}.ts`)
    expect(await io.history('/tree', 'base', paths)).toEqual(['one', 'two'])
    expect(git).toHaveBeenCalledWith([
      '-C',
      '/tree',
      'log',
      '--since=12.months',
      '--format=%s',
      'base',
      '--',
      ...paths.slice(0, 50),
    ])
  })

  it('reads the tree head with git', async () => {
    const { io, git } = setup()
    git.mockResolvedValue('abc123\n')
    expect(await io.treeHead('/tree')).toBe('abc123')
    expect(git).toHaveBeenCalledWith(['-C', '/tree', 'rev-parse', 'HEAD'])
  })

  it('returns undefined history when git cannot read the base', async () => {
    const { io, git } = setup()
    git.mockRejectedValue(new Error('bad object'))
    expect(await io.history('/tree', 'base', ['a.ts'])).toBeUndefined()
  })

  it('runs a documentation search in the tree and returns its output', async () => {
    const { io, git } = setup()
    git.mockResolvedValue('docs/a.md\0 3\0text\n')
    expect(await io.docGrep('/tree', ['grep', '-e', 'x'])).toBe('docs/a.md\0 3\0text\n')
    expect(git).toHaveBeenCalledWith(['-C', '/tree', 'grep', '-e', 'x'])
  })

  it('reads a search that matched nothing (exit 1) as no output', async () => {
    const { io, git } = setup()
    git.mockRejectedValue(Object.assign(new Error('exit 1'), { code: 1 }))
    expect(await io.docGrep('/tree', ['grep'])).toBe('')
  })

  it('rethrows any other failure of the documentation search', async () => {
    const { io, git } = setup()
    const failure = Object.assign(new Error('not a repository'), { code: 128 })
    git.mockRejectedValue(failure)
    await expect(io.docGrep('/tree', ['grep'])).rejects.toBe(failure)
  })

  it('reads full commit messages in the range, without merges, split on NUL', async () => {
    const { io, git } = setup()
    git.mockResolvedValue('one\n\nbody\0two\n\0\n')
    expect(await io.commitMessages('/t', 'b', 'h')).toEqual(['one\n\nbody', 'two\n'])
    const args = git.mock.calls[0]?.[0] as string[]
    expect(args).toContain('--no-merges')
    expect(args.at(-1)).toBe('b..h')
  })

  it('builds rule sources from the explicit or default clone root', async () => {
    const git = vi.fn(async (_args: readonly string[]) => '')
    const run = vi.fn(async (_args: readonly string[]) => '')
    const io = createGhPrepareIo(target, run, git, async () => undefined, '/default', '/nowhere')
    const explicit = await io.ruleSources({
      headSha: 'abc',
      clones: '/nowhere',
      tree: '/t',
      baseSha: 'abcdef012',
    })
    expect(explicit.repo?.refLabel).toBe('base abcdef0')
    expect(explicit.related).toEqual([])
    const fallback = await io.ruleSources({ headSha: 'abc', baseSha: 'abcdef012' })
    expect(fallback.related).toEqual([])
  })

  it('reads the repository file from the default branch of the tree, else through the API', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (args.some((arg) => arg.endsWith('contents/.code-reviewer.json'))) {
        return '{"consumes":[{"repo":"o/api"}]}'
      }
      return args.some((arg) => arg.endsWith('/contents')) ? '.code-reviewer.json\n' : ''
    })
    const git = vi.fn(async (args: readonly string[]) => {
      if (args.includes('--abbrev-ref')) return 'origin/main\n'
      if (args[2] === 'show' && args[3]?.endsWith(':.code-reviewer.json')) {
        return '{"consumes":[{"repo":"o/lib"}]}'
      }
      if (args[2] === 'show') throw new Error('missing')
      return ''
    })
    const io = createGhPrepareIo(target, run, git, async () => undefined, undefined, '/nowhere')
    const viaTree = await io.ruleSources({ headSha: 'abc', tree: '/t', baseSha: 'abcdef012' })
    expect(git).toHaveBeenCalledWith(['-C', '/t', 'show', 'origin/main:.code-reviewer.json'])
    expect(viaTree.configs?.byRepo.get('o/r')?.consumes.map((c) => c.repo)).toEqual(['o/lib'])
    const viaApi = await io.ruleSources({ headSha: 'abc', baseSha: 'abcdef012' })
    expect(viaApi.configs?.byRepo.get('o/r')?.consumes.map((c) => c.repo)).toEqual(['o/api'])
  })
})

it('reads lockfiles at the reviewed SHA and distinguishes absence from failed reads', async () => {
  const { io, git, run } = setup()
  const args = { baseSha: 'base', headSha: 'tip' }
  const local = await io.ruleSources({ ...args, tree: '/tree' })
  expect(await local.readHead!('yarn.lock')).toBeUndefined()
  git.mockResolvedValueOnce('pnpm-lock.yaml').mockResolvedValueOnce('locked')
  expect(await local.readHead!('pnpm-lock.yaml')).toBe('locked')
  expect(git).toHaveBeenLastCalledWith(['-C', '/tree', 'show', 'tip:pnpm-lock.yaml'])
  git
    .mockResolvedValueOnce('fork\n')
    .mockResolvedValueOnce('pnpm-lock.yaml')
    .mockResolvedValueOnce('previous')
  expect(await local.readBase!('pnpm-lock.yaml')).toBe('previous')
  expect(git).toHaveBeenLastCalledWith(['-C', '/tree', 'show', 'fork:pnpm-lock.yaml'])
  const remote = await io.ruleSources(args)
  run.mockResolvedValueOnce('HTTP/2.0 200 OK\r\nContent-Type: text/plain\r\n\r\nlock')
  expect(await remote.readHead!('my app/yarn.lock')).toBe('lock')
  expect(run).toHaveBeenLastCalledWith([
    'api',
    '--include',
    '-H',
    'Accept: application/vnd.github.raw+json',
    'repos/o/r/contents/my%20app/yarn.lock?ref=tip',
  ])
})

it.each([{}, { tree: '/shallow' }])(
  'reads the old lockfile at the GitHub merge base when local history is unavailable %j',
  async (options) => {
    const { io, run, git } = setup()
    const sources = await io.ruleSources({ ...options, baseSha: 'base', headSha: 'tip' })
    git.mockRejectedValueOnce(new Error('missing common ancestor'))
    run.mockResolvedValueOnce('fork\n').mockResolvedValueOnce('old')
    expect(await sources.readBase!('pnpm-lock.yaml')).toBe('old')
    expect(run).toHaveBeenCalledWith([
      'api',
      'repos/o/r/compare/base...tip',
      '--jq',
      '.merge_base_commit.sha',
    ])
    expect(run.mock.calls.at(-1)?.[0]).toContain('repos/o/r/contents/pnpm-lock.yaml?ref=fork')
  },
)

it.each([
  ['HTTP/2.0 404 Not Found', 'missing', true],
  ['HTTP/1.1 503 Service Unavailable', '404', false],
  [undefined, 'HTTP 404', false],
] as const)(
  'uses the response status %s for missing remote files',
  async (stdout, message, absent) => {
    const { io, run } = setup()
    const sources = await io.ruleSources({ baseSha: 'base', headSha: 'tip' })
    const error = Object.assign(new Error(message), { stdout })
    run.mockRejectedValueOnce(error)
    const result = sources.readHead!('package-lock.json')
    if (absent) await expect(result).resolves.toBeUndefined()
    else await expect(result).rejects.toBe(error)
  },
)

it.each([
  ['https://ghe.test/o/r/pull/7', true],
  ['https://github.com/o/r/pull/7', false],
  ['https://ghe.test:8443/o/r/pull/7', false],
  [undefined, false],
] as const)('binds changelog access to the deployment of %s', async (prUrl, matches) => {
  const { run, git } = setup()
  const token = vi.fn(async () => 'installation')
  const io = createGhPrepareIo(
    target,
    run,
    git,
    async () => undefined,
    undefined,
    '/nowhere',
    {},
    { url: 'https://ghe.test/api/v3', token },
  )
  const { github } = await io.ruleSources({ baseSha: 'base', headSha: 'tip', prUrl })
  expect(github?.url).toBe('https://ghe.test/api/v3')
  if (!matches) {
    expect(await github?.token()).toBeUndefined()
    expect(token).not.toHaveBeenCalled()
    return
  }
  expect(await github?.token()).toBe('installation')
  expect(token).toHaveBeenCalledWith('o', 'r')
})
