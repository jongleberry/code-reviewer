import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP } from '../run/fake-deps.mts'
import { REQUESTED, result, setup } from '../wait/wait-fake-io.mts'
import { Precondition } from '../run/preflight.mts'
import { AppNotInstalledError } from '../gh-cli/index.mts'
import { line } from './command-replies-line.mts'
import { ExecError } from '../review/benchmark/exec.mts'
import { runReviewCommand } from './command.mts'
import { createWaitRun, parseTimeout, runWaitCommand } from './command-wait.mts'

const entry = expect.stringMatching(/bin[/\\]code-reviewer\.mts$/u)

let dir: string
let out: string[]

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wait-cmd-'))
  out = []
  vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
    out.push(String(text))
    return true
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

const printed = () => JSON.parse(out.join('')) as Record<string, unknown>

describe('parseTimeout', () => {
  it.each([
    [undefined, 7200],
    ['2h', 7200],
    ['30m', 1800],
    ['90s', 90],
    ['45', 45],
  ])('reads %s', (text, seconds) => expect(parseTimeout(text)).toBe(seconds))

  it.each(['', 'soon', '0', '-5m', '2d'])('refuses %j', (text) =>
    expect(() => parseTimeout(text)).toThrow('--timeout must be a duration'),
  )
})

describe('the real GitHub reads', () => {
  it.each([
    line({ exitCode: 0, outcome: 'applied' }),
    line({ exitCode: 10, outcome: 'held', applyCommand: 'apply' }),
    line({ exitCode: 11 }),
    line({ exitCode: 12, outcome: 'error', reason: 'bad config' }),
    line({ exitCode: 13, outcome: 'error', reason: 'failed' }),
  ])('runs replies in a child and preserves exit $exitCode', async (answer) => {
    const { deps } = setup({ calls: [], stateDir: dir })
    const stdout = JSON.stringify(answer)
    if (answer.exitCode === 0) deps.exec.mockResolvedValueOnce(stdout)
    else deps.exec.mockRejectedValueOnce(new ExecError('exit', answer.exitCode, stdout, undefined))
    const result = await createWaitRun(deps).replies({ repo: 'acme/widgets', pr: 4 })
    expect(deps.exec).toHaveBeenCalledWith(process.execPath, [
      entry,
      'replies',
      '--repo',
      'acme/widgets',
      '--pr',
      '4',
      '--post',
      'auto',
    ])
    expect(result).toEqual(answer)
  })

  it('keeps the child failure and its diagnostics when replies JSON is truncated', async () => {
    const { deps } = setup({ calls: [], stateDir: dir })
    const failure = Object.assign(new Error('terminated'), { signal: 'SIGTERM', stderr: 'stopped' })
    const error = new ExecError('child exited', null, '{"exitCode":', failure)
    deps.exec.mockRejectedValueOnce(error)

    await expect(createWaitRun(deps).replies({ repo: 'acme/widgets', pr: 4 })).rejects.toBe(error)
    expect(error.cause).toBeInstanceOf(SyntaxError)
    expect((error.cause as SyntaxError).cause).toBe(failure)
  })

  it.each([
    new ExecError('spawn failed', 'ENOENT', '', undefined),
    new ExecError('unexpected exit', 1, JSON.stringify(line({ exitCode: 11 })), undefined),
  ])('propagates a child failure without a matching reply line: $message', async (error) => {
    const { deps } = setup({ calls: [], stateDir: dir })
    deps.exec.mockRejectedValueOnce(error)
    await expect(createWaitRun(deps).replies({ repo: 'acme/widgets', pr: 4 })).rejects.toBe(error)
  })

  it('sweeps an owner by running `outcomes --owner` as a child the signal kills, and runs the digest in a child', async () => {
    const fake = setup({ calls: [], stateDir: dir })
    const sweep = createWaitRun(fake.deps).sweep!
    const signal = new AbortController().signal
    fake.deps.exec.mockResolvedValueOnce('{"unread": []}')
    expect(await sweep.owner('acme', signal, 'tok')).toEqual({ complete: true, warnings: [] })
    expect(fake.deps.exec).toHaveBeenCalledWith(
      process.execPath,
      [expect.stringMatching(/bin[/\\]code-reviewer\.mts$/u), 'outcomes', '--owner', 'acme'],
      { signal, env: { CODE_REVIEWER_SWEEP_TOKEN: 'tok' } },
    )
    await sweep.digest()
    expect(fake.deps.exec).toHaveBeenLastCalledWith(process.execPath, [entry, 'outcomes', 'digest'])
  })

  it('fails an owner whose sweep could not read some pull requests, though outcomes exited 0', async () => {
    const fake = setup({ calls: [], stateDir: dir })
    const sweep = createWaitRun(fake.deps).sweep!
    fake.deps.exec.mockResolvedValueOnce(
      JSON.stringify({
        unread: ['acme/a#1: HTTP 502', 'acme/b#2: nope'],
        warnings: ['could not fetch into /clones/c'],
      }),
    )
    expect(await sweep.owner('acme', new AbortController().signal, 'tok')).toEqual({
      complete: true,
      failure: '2 pull request(s) could not be read: acme/a#1: HTTP 502; acme/b#2: nope',
      warnings: ['could not fetch into /clones/c'],
    })
  })

  it('reports a run the per-run cap cut short as not complete, with its warnings', async () => {
    const fake = setup({ calls: [], stateDir: dir })
    const sweep = createWaitRun(fake.deps).sweep!
    fake.deps.exec.mockResolvedValueOnce(
      JSON.stringify({
        unread: [],
        notChecked: 3,
        behind: 3,
        warnings: ['acme/a#1 has more reviews'],
      }),
    )
    const signal = new AbortController().signal
    expect(await sweep.owner('acme', signal, 'tok')).toEqual({
      complete: false,
      warnings: ['acme/a#1 has more reviews'],
    })
  })

  it('asks for the pull request state and the comment author as the owner', async () => {
    const fake = setup({ calls: [], stateDir: dir })
    const gh = vi.fn(async (args: string[]) =>
      args[1]?.includes('/comments/') ? 'bot[bot]\n' : 'open\n',
    )
    fake.deps.runner.mockReturnValue(gh)
    const run = createWaitRun(fake.deps)
    expect(await run.isOpen({ repo: 'acme/widgets', pr: 4 })).toBe(true)
    expect(await run.commentAuthor('acme/widgets', 9)).toBe('bot[bot]')
    expect(fake.deps.runner).toHaveBeenCalledWith('acme', 'widgets')
    expect(gh).toHaveBeenCalledWith(['api', 'repos/acme/widgets/pulls/4', '--jq', '.state'])
  })

  it('asks whether a pull request is open or merged', async () => {
    const fake = setup({ calls: [], stateDir: dir })
    const gh = vi.fn(async (_args: string[]) => 'true\n')
    fake.deps.runner.mockReturnValue(gh)
    const run = createWaitRun(fake.deps)
    expect(await run.isReviewable({ repo: 'acme/widgets', pr: 4 })).toBe(true)
    expect(gh).toHaveBeenCalledWith([
      'api',
      'repos/acme/widgets/pulls/4',
      '--jq',
      '.state == "open" or .merged',
    ])
    gh.mockResolvedValue('false\n')
    expect(await run.isReviewable({ repo: 'acme/widgets', pr: 4 })).toBe(false)
  })

  it('reads a closed pull request and a deleted comment', async () => {
    const fake = setup({ calls: [], stateDir: dir })
    fake.deps.runner.mockReturnValue(vi.fn(async () => 'closed\n'))
    const run = createWaitRun(fake.deps)
    expect(await run.isOpen({ repo: 'acme/widgets', pr: 4 })).toBe(false)
    fake.deps.runner.mockReturnValue(vi.fn(async () => '\n'))
    expect(await run.commentAuthor('acme/widgets', 9)).toBeUndefined()
  })
})

describe('a comment that gh cannot read', () => {
  const failing = (message: string) => {
    const fake = setup({ calls: [], stateDir: dir })
    fake.deps.runner.mockReturnValue(
      vi.fn(async () => {
        throw new Error(message)
      }),
    )
    return createWaitRun(fake.deps)
  }

  it('reads as gone when GitHub answers 404', async () => {
    const run = failing('Command failed: gh api ...\ngh: Not Found (HTTP 404)')
    expect(await run.commentAuthor('acme/widgets', 9)).toBeUndefined()
  })

  it('still throws for any other failure', async () => {
    const run = failing('gh: Server Error (HTTP 500)')
    await expect(run.commentAuthor('acme/widgets', 9)).rejects.toThrow('HTTP 500')
  })
})

describe('code-reviewer wait', () => {
  function command(options: { identity?: boolean } = {}) {
    const fake = setup({
      calls: [result([], { cursor: 'z' })],
      stateDir: dir,
    })
    fake.deps.runner.mockReturnValue(vi.fn(async () => ''))
    if (options.identity === false) fake.deps.authIdentity.mockResolvedValue({})
    return fake
  }

  it('waits on the owners, the request label and the default ignore list, and prints one line', async () => {
    const fake = command()
    const code = await runWaitCommand({ owner: 'acme,other', timeout: '1m' }, fake.deps, fake.run)
    expect(code).toBe(11)
    expect(fake.harness).toHaveBeenCalledWith({
      owners: ['acme', 'other'],
      labels: [REQUESTED],
      ignoreSenders: [APP.toLowerCase(), 'coderabbitai[bot]'],
      signal: expect.any(AbortSignal),
      after: undefined,
      since: expect.any(Date),
    })
    expect(out).toHaveLength(1)
    expect(printed()).toMatchObject({ outcome: 'timeout', timedOut: true, cursor: 'z' })
    expect(fake.deps.checkInstallation).toHaveBeenCalledWith('acme')
  })

  it('stops with exit 12 and a message when hook-harness is not logged in', async () => {
    const fake = command()
    fake.harness.mockImplementation(async function* () {
      yield* []
      throw new Precondition('hook-harness is not logged in: run `hook-harness login`')
    })
    expect(await runWaitCommand({ owner: 'acme' }, fake.deps, fake.run)).toBe(12)
    expect(printed()).toMatchObject({ outcome: 'error', exitCode: 12 })
    expect(String(printed().error)).toContain('hook-harness login')
  })

  it('lets flags set the ignore list, extra labels and the cursor name', async () => {
    const fake = command()
    await runWaitCommand(
      {
        owner: 'acme',
        'ignore-sender': ['other[bot]'],
        label: ['please review'],
        'cursor-name': 'mine',
      },
      fake.deps,
      fake.run,
    )
    expect(fake.harness).toHaveBeenCalledWith(
      expect.objectContaining({
        labels: ['please review', REQUESTED],
        ignoreSenders: [APP.toLowerCase(), 'other[bot]'],
      }),
    )
  })

  it.each([
    ['no owner', {}, 'wait needs --owner'],
    ['a bad owner', { owner: 'a b' }, 'owner'],
    ['a bad timeout', { owner: 'acme', timeout: 'soon' }, '--timeout must be'],
  ])('stops with a configuration problem for %s before any wait', async (_name, values, reason) => {
    const fake = command()
    expect(await runWaitCommand(values, fake.deps, fake.run)).toBe(12)
    expect(printed()).toMatchObject({ outcome: 'error', exitCode: 12 })
    expect(String(printed().error)).toContain(reason)
    expect(fake.harness).not.toHaveBeenCalled()
  })

  it('stops when the App is not installed for an owner, and fails on any other error', async () => {
    const fake = command()
    fake.deps.checkInstallation.mockRejectedValueOnce(
      new AppNotInstalledError('acme', undefined, 'x'),
    )
    expect(await runWaitCommand({ owner: 'acme' }, fake.deps, fake.run)).toBe(12)
    expect(String(printed().error)).toContain('not installed')
    out.length = 0
    fake.deps.checkInstallation.mockRejectedValueOnce(new Error('network'))
    expect(await runWaitCommand({ owner: 'acme' }, fake.deps, fake.run)).toBe(13)
  })

  it('checks no App installation under the gh login', async () => {
    const fake = command()
    fake.deps.authMode.mockReturnValue('gh')
    expect(await runWaitCommand({ owner: 'acme' }, fake.deps, fake.run)).toBe(11)
    expect(fake.deps.checkInstallation).not.toHaveBeenCalled()
  })

  it('stops when the reviewer identity is unknown', async () => {
    const fake = command({ identity: false })
    expect(await runWaitCommand({ owner: 'acme' }, fake.deps, fake.run)).toBe(12)
    expect(String(printed().error)).toContain('identity is unknown')
  })
})

describe('code-reviewer wait with a bad flag', () => {
  it("prints wait's JSON error line and exits with the configuration code", async () => {
    const fake = setup({ calls: [], stateDir: dir })
    expect(await runReviewCommand(['wait', '--owner', 'acme', '--unknown'], fake.deps)).toBe(12)
    expect(out).toHaveLength(1)
    expect(printed()).toMatchObject({ outcome: 'error', exitCode: 12 })
    expect(String(printed().error)).toContain('unknown')
  })
})
