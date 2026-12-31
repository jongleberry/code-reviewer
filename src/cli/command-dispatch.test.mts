import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./queue.mts', () => ({ listQueueFor: vi.fn(async () => [{ repo: 'acme/a', pr: 1 }]) }))

import {
  entry as queued,
  fakeIo,
  request,
  runResult,
  waitResult,
} from '../dispatch/dispatch-fake-io.mts'
import { lockFile, type LockEnv } from '../dispatch/lock.mts'
import { ExecError } from '../review/benchmark/exec.mts'
import { NO_CONFIGS, parseRepoConfig, type RepoConfigs } from '../review/rules/config.mts'
import { parkRequest, parkedRequests } from '../review/park-record.mts'
import { createTrackerIo } from '../tracker/io.mts'
import { createDispatchIo, runDispatchCommand, type DispatchValues } from './command-dispatch.mts'
import type { ReviewDeps } from './deps.mts'
import { listQueueFor } from './queue.mts'

const entry = expect.stringMatching(/bin[/\\]code-reviewer\.mts$/u)

let dir: string
let out: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dispatch-cmd-'))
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
const deps = (configs: RepoConfigs = NO_CONFIGS) =>
  ({
    configs: () => configs,
    exec: vi.fn(),
    tracker: () => createTrackerIo({ CODE_REVIEWER_STATE_DIR: dir }),
  }) as unknown as ReviewDeps & { exec: ReturnType<typeof vi.fn> }
const lockEnv = (pid: number, alive: number[] = []): LockEnv => ({
  pid,
  now: () => new Date('2026-12-19T01:00:00.000Z'),
  isAlive: (other) => alive.includes(other),
})

describe('runDispatchCommand', () => {
  it('prints the round status, returns its exit code and frees the lock', async () => {
    const { io } = fakeIo({ wait: waitResult({ requests: [request(1)] }) })
    await expect(runDispatchCommand({ owner: 'acme' }, deps(), io, lockEnv(100))).resolves.toBe(0)
    expect(printed()).toMatchObject({ outcome: 'done', ran: 1, posted: 1, exitCode: 0 })
    expect(() => readFileSync(lockFile(dir))).toThrow(/ENOENT/u)
  })

  it('passes --sweep to the round', async () => {
    const { io } = fakeIo({ queue: [] })
    await runDispatchCommand({ owner: 'acme', sweep: true }, deps(), io, lockEnv(100))
    expect(io.wait).not.toHaveBeenCalled()
  })

  it('sweeps the queue without waiting or forcing for --queue, and refuses --sweep with it', async () => {
    const { io, calls } = fakeIo({ queue: [{ ...queued(1), state: 'in-progress' }] })
    await runDispatchCommand({ owner: 'acme', queue: true }, deps(), io, lockEnv(100))
    expect(io.wait).not.toHaveBeenCalled()
    expect(calls).toEqual([])
    out.length = 0
    await expect(
      runDispatchCommand({ owner: 'acme', queue: true, sweep: true }, deps(), io, lockEnv(100)),
    ).resolves.toBe(12)
    expect(printed()).toMatchObject({ error: expect.stringContaining('give one') })
  })

  it('refuses before any work when another dispatcher holds the machine, naming it', async () => {
    writeFileSync(lockFile(dir), JSON.stringify({ pid: 55, startedAt: '2026-12-19T00:00:00.000Z' }))
    const { io } = fakeIo()
    await expect(
      runDispatchCommand({ owner: 'acme' }, deps(), io, lockEnv(100, [55])),
    ).resolves.toBe(12)
    expect(printed()).toMatchObject({
      outcome: 'error',
      exitCode: 12,
      error: expect.stringContaining('pid 55, started 2026-12-19T00:00:00.000Z'),
    })
    expect(io.wait).not.toHaveBeenCalled()
    expect(JSON.parse(readFileSync(lockFile(dir), 'utf8')).pid).toBe(55)
  })

  it('takes over the lock of a dispatcher that died', async () => {
    writeFileSync(lockFile(dir), JSON.stringify({ pid: 55, startedAt: '2026-12-19T00:00:00.000Z' }))
    const { io } = fakeIo({
      wait: waitResult({ timedOut: true, exitCode: 11, outcome: 'timeout' }),
    })
    await expect(runDispatchCommand({ owner: 'acme' }, deps(), io, lockEnv(100))).resolves.toBe(11)
    expect(printed()).toMatchObject({ outcome: 'idle' })
  })

  it('stops a missing owner before it takes the lock', async () => {
    const { io } = fakeIo()
    await expect(runDispatchCommand({}, deps(), io, lockEnv(100))).resolves.toBe(12)
    expect(printed()).toMatchObject({ error: 'dispatch needs --owner (a login, or a comma list).' })
    expect(() => readFileSync(lockFile(dir))).toThrow(/ENOENT/u)
  })

  it('reports an unexpected failure with exit 13 and still frees the lock', async () => {
    const { io } = fakeIo()
    io.waitFailures.mockImplementationOnce(() => {
      throw new Error('spawn failed')
    })
    await expect(runDispatchCommand({ owner: 'acme' }, deps(), io, lockEnv(100))).resolves.toBe(13)
    expect(printed()).toMatchObject({ outcome: 'error', exitCode: 13, error: 'spawn failed' })
    expect(() => readFileSync(lockFile(dir))).toThrow(/ENOENT/u)
  })
})

describe('the number of reviews at once', () => {
  const owners = (files: Record<string, unknown>): RepoConfigs => {
    const byOwner = new Map(
      Object.entries(files).map(([owner, limits]) => [
        owner,
        parseRepoConfig(JSON.stringify({ limits }), `${owner}.json`, 'owner'),
      ]),
    )
    return {
      ...NO_CONFIGS,
      byOwner,
      problems: [...byOwner.values()].flatMap((file) => file.problems),
    }
  }
  const peak = async (values: DispatchValues, configs?: RepoConfigs) => {
    const { io, state } = fakeIo({
      wait: waitResult({ requests: [1, 2, 3, 4, 5, 6].map((pr) => request(pr)) }),
    })
    await expect(runDispatchCommand(values, deps(configs), io, lockEnv(100))).resolves.toBe(0)
    return state.peak
  }

  it('is three when nothing sets it', async () => {
    expect(await peak({ owner: 'acme' })).toBe(3)
  })

  it('takes the lowest limits.reviewJobs of the owners, and --jobs over it', async () => {
    const configs = owners({ acme: { reviewJobs: 5 }, other: { reviewJobs: 2 } })
    expect(await peak({ owner: 'acme' }, configs)).toBe(5)
    expect(await peak({ owner: 'acme,other' }, configs)).toBe(2)
    expect(await peak({ owner: 'acme,other', jobs: '4' }, configs)).toBe(4)
  })

  it.each([
    ['a bad flag', { owner: 'acme', jobs: '0' }, {}, '--jobs must be a positive integer.'],
    [
      'a bad config value',
      { owner: 'acme' },
      { acme: { reviewJobs: 0 } },
      'acme.json limits.reviewJobs: must be an integer from 1 to 16',
    ],
  ])('stops before any work on %s', async (_name, values, files, message) => {
    const { io } = fakeIo()
    await expect(runDispatchCommand(values, deps(owners(files)), io, lockEnv(100))).resolves.toBe(
      12,
    )
    expect(printed()).toMatchObject({ error: expect.stringContaining(message) })
    expect(io.wait).not.toHaveBeenCalled()
  })
})

describe('createDispatchIo', () => {
  it('runs wait with every flag it was given and reads its line, even from a failed exit', async () => {
    const d = deps()
    const io = createDispatchIo(
      {
        owner: 'acme,other',
        timeout: '30m',
        'cursor-name': 'c',
        'ignore-sender': ['a[bot]'],
        label: ['x'],
      },
      d,
    )
    d.exec.mockRejectedValueOnce(
      new ExecError(
        'exit',
        12,
        JSON.stringify({ outcome: 'error', exitCode: 12, error: 'login' }),
        undefined,
      ),
    )
    await expect(io.wait()).resolves.toEqual({ outcome: 'error', exitCode: 12, error: 'login' })
    expect(d.exec).toHaveBeenCalledWith(process.execPath, [
      entry,
      'wait',
      '--owner',
      'acme,other',
      '--timeout',
      '30m',
      '--cursor-name',
      'c',
      '--ignore-sender',
      'a[bot]',
      '--label',
      'x',
      '--keep-parked',
    ])
  })

  it('runs wait with only its owner by default, and fails when the child prints nothing', async () => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme' }, d)
    d.exec.mockResolvedValueOnce('{"outcome":"timeout","exitCode":11}')
    await io.wait()
    expect(d.exec).toHaveBeenCalledWith(process.execPath, [
      entry,
      'wait',
      '--owner',
      'acme',
      '--keep-parked',
    ])
    d.exec.mockRejectedValueOnce(new ExecError('spawn failed', 'ENOENT', '', undefined))
    await expect(io.wait()).rejects.toThrow('spawn failed')
  })

  it('runs a request as `run` with its hold mode and force, and reads the line of a held exit', async () => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme' }, d)
    const held = runResult(10, { reason: 'held' })
    d.exec.mockRejectedValueOnce(new ExecError('exit', 10, JSON.stringify(held), undefined))
    await expect(io.run(request(4, { post: 'hold', force: true }))).resolves.toEqual(held)
    expect(d.exec).toHaveBeenCalledWith(process.execPath, [
      entry,
      'run',
      '--repo',
      'acme/widgets',
      '--pr',
      '4',
      '--post',
      'hold',
      '--force',
    ])
    d.exec.mockResolvedValueOnce(JSON.stringify(runResult(0)))
    await io.run(request(5))
    expect(d.exec).toHaveBeenLastCalledWith(process.execPath, [
      entry,
      'run',
      '--repo',
      'acme/widgets',
      '--pr',
      '5',
    ])
  })

  it('turns a run that printed no line into a failed one', async () => {
    const d = deps()
    d.exec.mockRejectedValueOnce(new ExecError('killed', 'SIGKILL', '', undefined))
    await expect(createDispatchIo({ owner: 'acme' }, d).run(request(4))).resolves.toMatchObject({
      exitCode: 13,
      pr: 4,
      reason: 'run printed no result: killed',
    })
  })

  it('reads the pull requests parked under --post hold, the failed-wait count and sleeps', async () => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme' }, d)
    const tracker = d.tracker()
    parkRequest(tracker, { repo: 'Acme/Widgets', pr: 4 }, '2999-01-01T00:00:00.000Z', 'hold')
    parkRequest(tracker, { repo: 'acme/other', pr: 5 }, '2999-01-01T00:00:00.000Z')
    expect([...io.parkedHolds()]).toEqual(['acme/widgets#4'])
    expect(io.waitFailures()).toBe(0)
    io.setWaitFailures(3)
    expect(io.waitFailures()).toBe(3)
    io.setWaitFailures(0)
    await expect(io.sleep(1)).resolves.toBeUndefined()
  })

  it('names the parked requests not yet due, and ends a sleep when its signal aborts', async () => {
    const d = deps()
    parkRequest(d.tracker(), { repo: 'Acme/widgets', pr: 4 }, '2999-01-01T00:00:00Z')
    parkRequest(d.tracker(), { repo: 'acme/widgets', pr: 5 }, '2020-01-01T00:00:00Z')
    const io = createDispatchIo({ owner: 'acme' }, d)
    expect([...io.parkedWaiting()]).toEqual(['acme/widgets#4'])
    const timer = new AbortController()
    const sleeping = io.sleep(60_000, timer.signal)
    timer.abort()
    await expect(sleeping).rejects.toThrow(/aborted/u)
  })

  it('drops a parked record once finished, leaving other requests alone', () => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme' }, d)
    const held = { repo: 'Acme/Widgets', pr: 4, headSha: null, post: 'hold' as const }
    const until = '2999-01-01T00:00:00.000Z'
    parkRequest(d.tracker(), held, until, 'hold')
    parkRequest(d.tracker(), { repo: 'acme/other', pr: 4 }, until, 'hold')
    expect([...io.parkedHolds()].toSorted()).toEqual(['acme/other#4', 'acme/widgets#4'])
    io.releaseParked(held)
    expect([...io.parkedHolds()]).toEqual(['acme/other#4'])
  })

  it.each([
    [undefined, 'wait-review-loop.gap'],
    ['mine', 'wait-mine.gap'],
  ])('drops the gap marker of cursor %s once it is swept', (name, file) => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme', 'cursor-name': name }, d)
    const path = join(d.tracker().dir, file)
    io.gapSwept()
    expect(d.tracker().read(path)).toBeUndefined()
    d.tracker().write(path, '2026-12-19T00:00:00.000Z')
    io.gapSwept()
    expect(d.tracker().read(path)).toBe('')
  })

  it('moves a parked record later, keeping its hold, and creates none', () => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme' }, d)
    const held = { repo: 'Acme/Widgets', pr: 4, headSha: null, post: 'hold' as const }
    parkRequest(d.tracker(), held, '2000-01-01T00:00:00.000Z', 'hold')
    io.deferParked({ repo: 'acme/widgets', pr: 4, headSha: null }, '2999-01-01T00:00:00.000Z')
    io.deferParked({ repo: 'acme/none', pr: 9, headSha: null }, '2999-01-01T00:00:00.000Z')
    expect(parkedRequests(d.tracker())).toMatchObject([
      { pr: 4, until: '2999-01-01T00:00:00.000Z', post: 'hold' },
    ])
  })

  it('reads the queue of the owners, writes outbox files in the state directory and tells the time', async () => {
    const d = deps()
    const io = createDispatchIo({ owner: 'acme,other' }, d)
    await expect(io.queue()).resolves.toEqual([{ repo: 'acme/a', pr: 1 }])
    expect(listQueueFor).toHaveBeenCalledWith(d, ['acme', 'other'], [])
    const path = io.outbox('x.json', '{"a":1}')
    expect(path).toBe(join(dir, 'outbox', 'x.json'))
    expect(readFileSync(path, 'utf8')).toBe('{"a":1}')
    expect(io.now()).toBeInstanceOf(Date)
  })
})
