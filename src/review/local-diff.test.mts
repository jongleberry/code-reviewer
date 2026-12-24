import { setImmediate } from 'node:timers/promises'
import { describe, expect, it, vi } from 'vitest'

import { CallTimeoutError } from '../gh-cli/index.mts'
import { localDiffBetween, pullRange, parseNumstat } from './local-diff.mts'
import { DiffUnavailableError } from './diff-unavailable.mts'
import { createGhPrepareIo } from './prepare-io.mts'

const target = { repo: 'o/r', pr: 7 }

function gitFake() {
  return vi.fn(async (args: readonly string[]) => {
    if (args[2] === 'rev-parse') return 'ttt\n'
    if (args[2] === 'merge-base' && args[3] === '--is-ancestor') {
      // The head is not in the base branch tip's history: the pull request has not merged.
      return args[4] === 'hhh' ? Promise.reject(new Error('exit 1')) : ''
    }
    if (args[2] === 'merge-base') return 'mmm\n'
    return args[2] === 'diff' ? 'LOCAL' : ''
  })
}

describe('pullRange and localDiffBetween', () => {
  it('takes the base branch tip as the base, then fetches both commits and diffs the merge base', async () => {
    const run = vi.fn(async () => '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}')
    const git = gitFake()
    const range = await pullRange(target, run, git, '/tree')
    expect(range).toEqual({ baseSha: 'ttt', headSha: 'hhh' })
    expect(await localDiffBetween(git, '/tree', range.baseSha, range.headSha)).toBe('LOCAL')
    expect(git.mock.calls.map(([args]) => args.slice(2))).toEqual([
      ['fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main', 'bbb'],
      ['rev-parse', '--verify', 'refs/remotes/origin/main^{commit}'],
      ['merge-base', '--is-ancestor', 'bbb', 'ttt'],
      ['merge-base', '--is-ancestor', 'hhh', 'ttt'],
      ['fetch', '--quiet', 'origin', 'ttt', 'hhh'],
      ['merge-base', 'ttt', 'hhh'],
      ['diff', '--no-color', '--no-ext-diff', 'mmm', 'hhh'],
    ])
  })
})

describe('createGhPrepareIo diff', () => {
  const run = vi.fn(async (args: readonly string[]) =>
    args[1] === 'diff' ? 'REMOTE' : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}',
  )

  it('diffs in the tree when there is one', async () => {
    const io = createGhPrepareIo(
      target,
      run,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    expect(await io.diff('/tree')).toBe('LOCAL')
  })

  it('asks GitHub without a tree, or when git fails', async () => {
    const io = createGhPrepareIo(
      target,
      run,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    expect(await io.diff()).toBe('REMOTE')
    const git = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const broken = createGhPrepareIo(target, run, git, async () => undefined, undefined, '/nowhere')
    expect(await broken.diff('/tree')).toBe('REMOTE')
    expect(broken.localProblems?.()).toEqual([
      "the local diff failed twice, so GitHub's was used: no such commit",
    ])
  })

  it('does not repeat a local diff whose fetch already ran to its time limit twice', async () => {
    const stall = new CallTimeoutError('git fetch', 120_000, undefined)
    const base = gitFake()
    const diffFetch = (args: readonly string[]) => args.includes('fetch') && args.includes('ttt')
    const git = vi.fn(async (args: readonly string[]) =>
      diffFetch(args) ? Promise.reject(stall) : base(args),
    )
    const io = createGhPrepareIo(target, run, git, async () => undefined, undefined, '/nowhere')
    expect(await io.diff('/tree')).toBe('REMOTE')
    expect(git.mock.calls.filter(([args]) => diffFetch(args))).toHaveLength(1)
    expect(io.localProblems?.()).toEqual([expect.stringContaining('git fetch was stopped')])
  })

  it('retries a failed local diff once, then reads it without asking GitHub or noting a problem', async () => {
    const base = gitFake()
    let fetches = 0
    const flaky = vi.fn(async (args: readonly string[]) => {
      // The first fetch of the commits fails, as under a lock held by another review.
      if (args[2] === 'fetch' && args.includes('ttt') && fetches++ === 0) {
        throw new Error('cannot lock ref')
      }
      return base(args)
    })
    const run = vi.fn(async (args: readonly string[]) =>
      args[1] === 'diff'
        ? Promise.reject(new Error('HTTP 406: maximum number of files (300)'))
        : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}',
    )
    const io = createGhPrepareIo(target, run, flaky, async () => undefined, undefined, '/nowhere')
    expect(await io.diff('/tree')).toBe('LOCAL')
    expect(run).not.toHaveBeenCalledWith(expect.arrayContaining(['diff']))
    expect(io.localProblems?.()).toEqual([])
  })

  it('notes a failed local file list when GitHub gives it instead', async () => {
    const git = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const run = async (args: readonly string[]) =>
      args[0] === 'api'
        ? '[{"filename":"remote.ts","additions":1,"deletions":0}]'
        : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}'
    const io = createGhPrepareIo(target, run, git, async () => undefined, undefined, '/nowhere')
    expect(await io.files('/tree')).toEqual([{ path: 'remote.ts', lines: 1 }])
    expect(io.localProblems?.()).toEqual([
      "the local file list failed, so GitHub's was used: no such commit",
    ])
  })

  it('reads a pull request above 300 files from the local diff when GitHub refuses it', async () => {
    const tooLarge = new Error(
      'could not find pull request diff: HTTP 406: maximum number of files (300)',
    )
    const refusing = vi.fn(async (args: readonly string[]) =>
      args[1] === 'diff'
        ? Promise.reject(tooLarge)
        : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}',
    )
    const io = createGhPrepareIo(
      target,
      refusing,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    expect(await io.diff('/tree')).toBe('LOCAL')
    expect(refusing).not.toHaveBeenCalledWith(expect.arrayContaining(['diff']))
    expect(io.localProblems?.()).toEqual([])
  })

  it('says why both reads failed, and that a size refusal is not retryable', async () => {
    const git = vi.fn(async () => Promise.reject(new Error('fatal: cannot lock ref')))
    const refusing = async (args: readonly string[]) =>
      args[1] === 'diff'
        ? Promise.reject(
            new Error('HTTP 406: Sorry, the diff exceeded the maximum number of files (300)'),
          )
        : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}'
    const io = createGhPrepareIo(
      target,
      refusing,
      git,
      async () => undefined,
      undefined,
      '/nowhere',
    )
    const error = await io.diff('/tree').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DiffUnavailableError)
    expect(error).toMatchObject({ tooLarge: true })
    expect((error as Error).message).toContain('fatal: cannot lock ref')
    expect((error as Error).message).toContain('maximum number of files (300)')
  })

  it('names rejections that are not errors', async () => {
    const git = vi.fn(async () => Promise.reject('plain git failure'))
    const failing = async (args: readonly string[]) =>
      args[1] === 'diff'
        ? Promise.reject('plain api failure')
        : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}'
    const io = createGhPrepareIo(target, failing, git, async () => undefined, undefined, '/nowhere')
    const error = await io.diff('/tree').catch((caught: unknown) => caught)
    expect(error).toMatchObject({ tooLarge: false })
    expect((error as Error).message).toContain('plain git failure')
    expect((error as Error).message).toContain('plain api failure')
  })

  it('does not call a failure of GitHub too large when it was something else', async () => {
    const git = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const failing = async (args: readonly string[]) =>
      args[1] === 'diff'
        ? Promise.reject(new Error('HTTP 502'))
        : '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}'
    const io = createGhPrepareIo(target, failing, git, async () => undefined, undefined, '/nowhere')
    await expect(io.diff('/tree')).rejects.toMatchObject({ tooLarge: false })
  })
})

describe('parseNumstat', () => {
  it('keeps a tab inside a path, reads a rename from its own records, and counts a binary file as 0', () => {
    expect(
      parseNumstat('1\t2\tsrc/a\tb.ts\0' + '3\t0\t\0old.ts\0new.ts\0' + '-\t-\timage.png\0'),
    ).toEqual([
      { path: 'src/a\tb.ts', lines: 3 },
      { path: 'new.ts', lines: 3, renamed: true },
      { path: 'image.png', lines: 0 },
    ])
  })
})

describe('createGhPrepareIo base', () => {
  const run = vi.fn(async (args: readonly string[]) => {
    if (args[1] === 'diff') return 'REMOTE'
    if (args[0] === 'api') return '[{"filename":"remote.ts","additions":1,"deletions":0}]'
    return '{"baseRefOid":"bbb","baseRefName":"main","headRefOid":"hhh"}'
  })

  it('is the local base when the diff and the file list were both computed against it', async () => {
    const io = createGhPrepareIo(
      target,
      run,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    expect(await io.base('/tree')).toBe('ttt')
  })

  it('reads the diff, the file list and the base from one retried local read', async () => {
    const base = gitFake()
    let fetches = 0
    const flaky = vi.fn(async (args: readonly string[]) => {
      if (args[2] === 'fetch' && args.includes('ttt') && fetches++ === 0) {
        throw new Error('cannot lock ref')
      }
      return base(args)
    })
    const io = createGhPrepareIo(target, run, flaky, async () => undefined, undefined, '/nowhere')
    const [diff, files, local] = await Promise.all([
      io.diff('/tree'),
      io.files('/tree'),
      io.base('/tree'),
    ])
    expect(diff).toBe('LOCAL')
    expect(files.map((file) => file.path)).not.toContain('remote.ts')
    expect(local).toBe('ttt')
    expect(io.localProblems?.()).toEqual([])
  })

  it('falls back to GitHub for the diff and the file list together, with no local base', async () => {
    const failingDiff = vi.fn(async (args: readonly string[]) =>
      args[2] === 'diff' && args[3] === '--no-color'
        ? Promise.reject(new Error('fetch failed'))
        : gitFake()(args),
    )
    const fallen = createGhPrepareIo(
      target,
      run,
      failingDiff,
      async () => undefined,
      undefined,
      '/nowhere',
    )
    expect(await fallen.diff('/tree')).toBe('REMOTE')
    expect((await fallen.files('/tree')).map((file) => file.path)).toEqual(['remote.ts'])
    expect(await fallen.base('/tree')).toBeUndefined()
  })
})

describe('createGhPrepareIo memberDiff', () => {
  const member = { number: 9, title: 'T', headRef: 'h', baseRef: 'b', headSha: 'hhh' }

  it('diffs a stack member in the tree by sha, without the API', async () => {
    const run = vi.fn(async () => 'API')
    const git = gitFake()
    const io = createGhPrepareIo(target, run, git, async () => undefined, undefined, '/nowhere')
    expect(await io.memberDiff(member, 'bbb', '/tree')).toBe('LOCAL')
    expect(git.mock.calls.map(([args]) => args.slice(2))).toEqual([
      ['fetch', '--quiet', 'origin', 'bbb', 'hhh'],
      ['merge-base', 'bbb', 'hhh'],
      ['diff', '--no-color', '--no-ext-diff', 'mmm', 'hhh'],
    ])
    expect(run).not.toHaveBeenCalled()
  })

  it('falls back to the API without a tree or when git fails', async () => {
    const run = vi.fn(async (_args: readonly string[]) => 'API')
    const failing = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const io = createGhPrepareIo(target, run, failing, async () => undefined, undefined, '/nowhere')
    expect(await io.memberDiff(member, 'bbb', '/tree')).toBe('API')
    expect(await io.memberDiff(member, 'bbb')).toBe('API')
    expect(run).toHaveBeenCalledWith(['pr', 'diff', '9', '-R', 'o/r', '--color', 'never'])
  })

  it('names the local and the GitHub failure of a member diff and of a compare diff', async () => {
    const run = vi.fn(async () => Promise.reject(new Error('HTTP 406 PullRequest.diff too_large')))
    const failing = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const io = createGhPrepareIo(target, run, failing, async () => undefined, undefined, '/nowhere')
    for (const read of [
      () => io.memberDiff(member, 'bbb', '/tree'),
      () => io.compareDiff('bbb', 'hhh', '/tree'),
    ]) {
      const error = await read().catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(DiffUnavailableError)
      expect(error).toMatchObject({ tooLarge: true })
      expect((error as Error).message).toContain('no such commit')
    }
  })

  it('retries a compare diff once before asking GitHub', async () => {
    const run = vi.fn(async (_args: readonly string[]) => 'API')
    const base = gitFake()
    let fetches = 0
    const flaky = vi.fn(async (args: readonly string[]) => {
      if (args[2] === 'fetch' && fetches++ === 0) throw new Error('cannot lock ref')
      return base(args)
    })
    const io = createGhPrepareIo(target, run, flaky, async () => undefined, undefined, '/nowhere')
    expect(await io.compareDiff('bbb', 'hhh', '/tree')).toBe('LOCAL')
    expect(run).not.toHaveBeenCalled()
    expect(io.localProblems?.()).toEqual([])
  })

  it('notes no GitHub fallback when GitHub failed too', async () => {
    const run = vi.fn(async () => Promise.reject(new Error('HTTP 502')))
    const failing = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const io = createGhPrepareIo(target, run, failing, async () => undefined, undefined, '/nowhere')
    await expect(io.memberDiff(member, 'bbb', '/tree')).rejects.toBeInstanceOf(DiffUnavailableError)
    expect(io.localProblems?.()).toEqual([])
  })

  it('notes the local failure of a compare diff that GitHub then gave', async () => {
    const run = vi.fn(async (_args: readonly string[]) => 'API')
    const failing = vi.fn(async () => Promise.reject(new Error('no such commit')))
    const io = createGhPrepareIo(target, run, failing, async () => undefined, undefined, '/nowhere')
    expect(await io.compareDiff('bbb', 'hhh', '/tree')).toBe('API')
    expect(io.localProblems?.()).toEqual([
      "the local diff failed twice, so GitHub's was used: no such commit",
    ])
  })

  it('rejects when GitHub refuses a diff above 300 files and there is no local diff', async () => {
    const tooLarge = new Error('HTTP 406 PullRequest.diff too_large')
    const run = vi.fn(async () => Promise.reject(tooLarge))
    const io = createGhPrepareIo(
      target,
      run,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    await expect(io.memberDiff(member, 'bbb')).rejects.toBe(tooLarge)
  })
})

describe('createGhPrepareIo stackInput', () => {
  it('reads the open pull requests and the default branch', async () => {
    const run = vi.fn(async (args: readonly string[]) =>
      args.includes('.default_branch')
        ? 'main\n'
        : '{"number":7,"title":"T","headRef":"h","baseRef":"main","headSha":"s","headRepo":"o/r"}',
    )
    const io = createGhPrepareIo(
      target,
      run,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    expect(await io.stackInput()).toMatchObject({ pr: 7, defaultBranch: 'main' })
  })

  it('waits for the default branch after the open pull requests fail', async () => {
    const first = new Error('pulls are down')
    let settled = false
    const run = vi.fn(async (args: readonly string[]) => {
      if (!args.includes('.default_branch')) throw first
      await setImmediate()
      settled = true
      return 'main\n'
    })
    const io = createGhPrepareIo(
      target,
      run,
      gitFake(),
      async () => undefined,
      undefined,
      '/nowhere',
    )
    await expect(io.stackInput()).rejects.toBe(first)
    expect(settled).toBe(true)
  })
})
