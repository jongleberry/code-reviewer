import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../review/index.mts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../review/index.mts')>()),
  listQueue: vi.fn(async () => [{ repo: 'acme/a', pr: 1 }]),
  claimReview: vi.fn(async () => ({ claimed: true })),
  abortReview: vi.fn(async () => ({ added: [] })),
  skipPullRequest: vi.fn(async () => ({
    headSha: 'h'.repeat(40),
    url: 'https://example.test/skip',
    added: ['done'],
    removed: ['busy'],
  })),
  prepareReview: vi.fn(async () => ({ headSha: 'h' })),
  resolveThreads: vi.fn(async (_run: unknown, ids: string[]) => ids),
  reviewStatus: vi.fn(async () => ({ current: false })),
}))

import {
  abortReview,
  claimReview,
  reviewStatus,
  listQueue,
  DEFAULT_LABELS,
  prepareReview,
  resolveThreads,
  skipPullRequest,
} from '../review/index.mts'
import { DEFAULT_PLAN_VALUES } from '../review/plan-settings.mts'
import { NO_CONFIGS, parseRepoConfig } from '../review/rules/config.mts'
import { runLoopCommand, skipCommand } from './command-loop.mts'
import { BOB, BOB_LABELS, fakeDeps, targetConfig } from './command-loop-fake-io.mts'

const TARGET = { repo: 'acme/widgets', pr: 4 }

/** What the check-run lookup prints for this App's one run at the head. */
const finishedCheck = (state: Record<string, unknown> = {}) =>
  `${JSON.stringify({ id: 4, slug: 'my-app', url: 'u', status: 'completed', conclusion: 'success', title: 'Approve', summary: 's', detailsUrl: null, ...state })}\n`
const target = () => TARGET
afterEach(() => void vi.clearAllMocks())

describe('runLoopCommand', () => {
  it('reports the auth mode and the identity that is trusted', async () => {
    await expect(runLoopCommand('auth', {}, target, fakeDeps().deps)).resolves.toEqual({
      mode: 'app',
      login: 'my-app[bot]',
    })
    await expect(runLoopCommand('auth', {}, target, fakeDeps('gh').deps)).resolves.toEqual({
      mode: 'gh',
    })
  })

  it('lists the queue for --owner', async () => {
    const { deps, run, runner } = fakeDeps()
    await expect(runLoopCommand('queue', { owner: 'acme' }, target, deps)).resolves.toEqual([
      { repo: 'acme/a', pr: 1 },
    ])
    expect(runner).toHaveBeenCalledWith('acme')
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', [], DEFAULT_LABELS)
  })

  it('lists the queue of every owner in a comma list, in order', async () => {
    const { deps, run, runner } = fakeDeps()
    const byOwner = (async (_run: unknown, owner: string) =>
      owner === 'acme' ? [{ repo: 'acme/a', pr: 1 }] : [{ repo: 'other/b', pr: 2 }]) as never
    vi.mocked(listQueue).mockImplementationOnce(byOwner).mockImplementationOnce(byOwner)
    await expect(runLoopCommand('queue', { owner: 'acme,other,' }, target, deps)).resolves.toEqual([
      { repo: 'acme/a', pr: 1 },
      { repo: 'other/b', pr: 2 },
    ])
    expect(runner).toHaveBeenCalledWith('acme')
    expect(runner).toHaveBeenCalledWith('other')
    expect(listQueue).toHaveBeenCalledWith(run, 'other', [], DEFAULT_LABELS)
  })

  it('keeps a merged pull request only while its merged head has no review', async () => {
    const { deps } = fakeDeps()
    vi.mocked(listQueue).mockResolvedValueOnce([
      { repo: 'acme/a', pr: 1 },
      { repo: 'acme/a', pr: 2, merged: true },
      { repo: 'acme/a', pr: 3, merged: true },
    ] as never)
    vi.mocked(reviewStatus)
      .mockResolvedValueOnce({ current: false } as never)
      .mockResolvedValueOnce({ current: true } as never)
    await expect(runLoopCommand('queue', { owner: 'acme' }, target, deps)).resolves.toEqual([
      { repo: 'acme/a', pr: 1 },
      { repo: 'acme/a', pr: 2, merged: true },
    ])
    expect(reviewStatus).toHaveBeenCalledTimes(2)
  })

  it('keeps a merged pull request whose review read fails, and every other entry', async () => {
    const { deps } = fakeDeps()
    vi.mocked(listQueue).mockResolvedValueOnce([
      { repo: 'acme/a', pr: 1 },
      { repo: 'acme/a', pr: 2, merged: true },
      { repo: 'acme/a', pr: 3, merged: true },
    ] as never)
    vi.mocked(reviewStatus)
      .mockRejectedValueOnce(new Error('HTTP 502'))
      .mockResolvedValueOnce({ current: true } as never)
    await expect(runLoopCommand('queue', { owner: 'acme' }, target, deps)).resolves.toEqual([
      { repo: 'acme/a', pr: 1 },
      { repo: 'acme/a', pr: 2, merged: true },
    ])
  })

  it('passes the repo name to the runner for a single repo', async () => {
    const { deps, run, runner } = fakeDeps()
    await runLoopCommand('queue', { repo: ['acme/a'] }, target, deps)
    expect(runner).toHaveBeenCalledWith('acme', 'a')
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', ['acme/a'], DEFAULT_LABELS)
  })

  it('searches an owner with the labels its file sets', async () => {
    const { deps, run } = fakeDeps()
    await runLoopCommand('queue', { owner: 'Bob' }, target, deps)
    expect(listQueue).toHaveBeenCalledWith(run, 'Bob', [], BOB_LABELS)
  })

  it('also searches repositories of an owner whose files change the search labels', async () => {
    const { deps, run, runner } = fakeDeps()
    const entry = (repo: string, pr: number) => ({ repo, pr })
    vi.mocked(listQueue)
      .mockResolvedValueOnce([entry('acme/a', 1), entry('acme/a', 1), entry('Acme/B', 9)] as never)
      .mockResolvedValueOnce([entry('acme/b', 2), entry('acme/b', 2)] as never)
      .mockResolvedValueOnce([entry('acme/h', 3)] as never)
    await expect(runLoopCommand('queue', { owner: 'acme' }, target, deps)).resolves.toEqual([
      entry('acme/a', 1),
      entry('acme/b', 2),
      entry('acme/h', 3),
    ])
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', [], DEFAULT_LABELS)
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', ['acme/b'], {
      ...DEFAULT_LABELS,
      processing: 'busy',
    })
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', ['acme/h'], {
      ...DEFAULT_LABELS,
      held: 'parked',
    })
    expect(runner).toHaveBeenCalledWith('acme', 'b')
  })

  it('groups several repos per owner and label set and concatenates results', async () => {
    const { deps, run, runner } = fakeDeps()
    vi.mocked(listQueue)
      .mockResolvedValueOnce(['one'] as never)
      .mockResolvedValueOnce(['two'] as never)
      .mockResolvedValueOnce(['three'] as never)
    await expect(
      runLoopCommand('queue', { repo: ['acme/a', 'bob/c', 'acme/b', 'acme/d'] }, target, deps),
    ).resolves.toEqual(['one', 'two', 'three'])
    expect(runner).toHaveBeenCalledWith('acme', undefined)
    expect(runner).toHaveBeenCalledWith('bob', 'c')
    expect(runner).toHaveBeenCalledWith('acme', 'b')
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', ['acme/a', 'acme/d'], DEFAULT_LABELS)
    expect(listQueue).toHaveBeenCalledWith(run, 'bob', ['bob/c'], BOB_LABELS)
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', ['acme/b'], {
      ...DEFAULT_LABELS,
      processing: 'busy',
    })
  })

  it('searches a named repository with the labels of its own file, reading only that file', async () => {
    const { deps, run } = fakeDeps()
    await runLoopCommand('queue', { repo: ['acme/c'] }, target, deps)
    expect(listQueue).toHaveBeenCalledWith(run, 'acme', ['acme/c'], {
      ...DEFAULT_LABELS,
      requested: 'please review',
    })
    expect(targetConfig.mock.calls).toEqual([['acme/c']])
  })

  it('needs an owner or a repo for the queue', async () => {
    await expect(runLoopCommand('queue', {}, target, fakeDeps().deps)).rejects.toThrow(
      'queue needs --owner or --repo.',
    )
  })

  it('hands the claim a re-check that asks whether a review of the head has appeared since', async () => {
    const { deps } = fakeDeps()
    await runLoopCommand('claim', {}, target, deps)
    const { reviewedSince } = vi.mocked(claimReview).mock.lastCall?.[2] ?? {}
    vi.mocked(reviewStatus).mockResolvedValueOnce({ current: true } as never)
    await expect(reviewedSince?.()).resolves.toBe(true)
    vi.mocked(reviewStatus).mockResolvedValueOnce({ current: false } as never)
    await expect(reviewedSince?.()).resolves.toBe(false)
  })

  it('claims with and without force', async () => {
    const { deps, labelIo, createLabelIo } = fakeDeps()
    await expect(runLoopCommand('claim', {}, target, deps)).resolves.toMatchObject({
      claimed: true,
      checkRun: { status: 'in_progress', via: 'check-run' },
    })
    expect(createLabelIo).toHaveBeenCalledWith(TARGET)
    expect(claimReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, {
      force: false,
      liveClaim: expect.any(Function),
      recordRetry: expect.any(Function),
      headReviewed: false,
      reviewedSince: expect.any(Function),
    })
    vi.mocked(reviewStatus).mockClear()
    await runLoopCommand('claim', { force: true }, target, deps)
    expect(claimReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, {
      force: true,
      liveClaim: expect.any(Function),
      recordRetry: expect.any(Function),
      headReviewed: false,
    })
    expect(reviewStatus).not.toHaveBeenCalled()
  })

  it('claims for a run that holds the claim without reading the status', async () => {
    const { deps, labelIo } = fakeDeps()
    vi.mocked(reviewStatus).mockClear()
    await runLoopCommand('claim', { ownClaim: true }, target, deps)
    expect(claimReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, {
      force: false,
      ownClaim: true,
      liveClaim: expect.any(Function),
      recordRetry: expect.any(Function),
      headReviewed: false,
      reviewedSince: expect.any(Function),
    })
    await expect(vi.mocked(claimReview).mock.lastCall?.[2]?.liveClaim?.()).resolves.toBe(false)
    expect(reviewStatus).not.toHaveBeenCalled()
  })

  it('declines a head the newest review covers and reports its status', async () => {
    const { deps, labelIo, run } = fakeDeps()
    const status = { current: true, verdict: 'Approve', headSha: 'h'.repeat(40) }
    vi.mocked(reviewStatus).mockResolvedValueOnce(status as never)
    // The check at the head is completed: posting finished.
    run.mockResolvedValueOnce(finishedCheck())
    vi.mocked(claimReview).mockResolvedValueOnce({
      claimed: false,
      reason: 'head already reviewed',
      labels: [],
    })
    await expect(runLoopCommand('claim', {}, target, deps)).resolves.toEqual({
      claimed: false,
      reason: 'head already reviewed',
      labels: [],
      status,
    })
    expect(claimReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, {
      force: false,
      liveClaim: expect.any(Function),
      recordRetry: expect.any(Function),
      headReviewed: true,
      headSha: 'h'.repeat(40),
      liveHeadSha: 'h'.repeat(40),
    })
    const live = vi.mocked(claimReview).mock.lastCall?.[2]?.liveClaim
    run.mockResolvedValueOnce(finishedCheck({ status: 'in_progress', conclusion: null }))
    await expect(live?.()).resolves.toBe(true)
    run.mockResolvedValueOnce(finishedCheck())
    await expect(live?.()).resolves.toBe(false)
  })

  it('claims a reviewed head whose check is not completed, so a partial post is finished', async () => {
    const { deps, labelIo, run } = fakeDeps()
    const status = { current: true, verdict: 'Approve', headSha: 'h'.repeat(40) }
    vi.mocked(reviewStatus).mockResolvedValueOnce(status as never)
    run.mockResolvedValueOnce(finishedCheck({ status: 'in_progress', conclusion: null }))
    await runLoopCommand('claim', {}, target, deps)
    expect(claimReview).toHaveBeenLastCalledWith(
      labelIo,
      DEFAULT_LABELS,
      expect.objectContaining({ headReviewed: false }),
    )
  })

  it('stops with the reason, claiming nothing, when the check of a reviewed head cannot be read', async () => {
    const { deps, run } = fakeDeps()
    vi.mocked(reviewStatus).mockResolvedValueOnce({
      current: true,
      verdict: 'Approve',
      headSha: 'h'.repeat(40),
    } as never)
    run.mockRejectedValueOnce(new Error('gh: Bad Gateway (HTTP 502)'))
    await expect(runLoopCommand('claim', {}, target, deps)).rejects.toThrow(
      /whether it is reviewed is unknown: .*502/u,
    )
    expect(claimReview).not.toHaveBeenCalled()
  })

  it('gives the claim back and fails when the in-progress check run cannot be opened', async () => {
    const { deps, labelIo, run } = fakeDeps()
    vi.mocked(claimReview).mockResolvedValueOnce({
      claimed: true,
      added: [DEFAULT_LABELS.processing],
      removed: [DEFAULT_LABELS.requested],
    } as never)
    // The rebase gate reads the pull request first; a failed read lets the claim go ahead.
    run.mockRejectedValueOnce(new Error('rebase gate read failed'))
    run.mockRejectedValueOnce(new Error('403'))
    await expect(runLoopCommand('claim', {}, target, deps)).rejects.toThrow(
      'could not open the check run, so the claim was given up: 403',
    )
    expect(labelIo.add).toHaveBeenCalledWith([DEFAULT_LABELS.requested])
    expect(labelIo.remove).toHaveBeenCalledWith(DEFAULT_LABELS.processing)
  })

  it('still reports the check run failure when giving the claim back fails too', async () => {
    const { deps, labelIo, run } = fakeDeps()
    vi.mocked(claimReview).mockResolvedValueOnce({
      claimed: true,
      added: [DEFAULT_LABELS.processing],
      removed: [],
    } as never)
    labelIo.remove.mockRejectedValueOnce(new Error('labels unavailable'))
    // The rebase gate reads the pull request first; a failed read lets the claim go ahead.
    run.mockRejectedValueOnce(new Error('rebase gate read failed'))
    run.mockRejectedValueOnce(new Error('403'))
    await expect(runLoopCommand('claim', {}, target, deps)).rejects.toThrow('403')
  })

  it('fails without touching the labels when a follow-up cannot open its check run', async () => {
    const { deps, labelIo, run } = fakeDeps()
    run.mockRejectedValueOnce(new Error('403'))
    await expect(runLoopCommand('claim', { ownClaim: true }, target, deps)).rejects.toThrow(
      'could not open the check run',
    )
    expect(labelIo.add).not.toHaveBeenCalled()
    expect(labelIo.remove).not.toHaveBeenCalled()
  })

  it('claims a reviewed head again when its description changed since the review', async () => {
    const { deps, labelIo } = fakeDeps()
    vi.mocked(reviewStatus).mockResolvedValueOnce({
      current: true,
      descriptionChanged: true,
      headSha: 'h',
    } as never)
    await runLoopCommand('claim', {}, target, deps)
    // No `reviewedSince`: the head was reviewed before the claim began, so that check would back off.
    expect(claimReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, {
      force: false,
      liveClaim: expect.any(Function),
      recordRetry: expect.any(Function),
      headReviewed: false,
      headSha: 'h',
      liveHeadSha: 'h',
    })
  })

  it('aborts with and without requeue and releases an interrupted reply claim', async () => {
    const { deps, labelIo } = fakeDeps()
    await runLoopCommand('abort', {}, target, deps)
    expect(abortReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, { requeue: false })
    const release = vi.fn(async () => undefined)
    Object.assign(labelIo, { replyOwner: async () => release })
    await runLoopCommand('abort', { requeue: true }, target, deps)
    expect(release).toHaveBeenCalledAfter(vi.mocked(abortReview))
    expect(abortReview).toHaveBeenLastCalledWith(labelIo, DEFAULT_LABELS, { requeue: true })
  })

  it('skips a pull request with its reason and requires one', async () => {
    const { deps, labelIo } = fakeDeps()
    await expect(runLoopCommand('skip', {}, target, deps)).rejects.toThrow('skip needs --reason.')
    await expect(runLoopCommand('skip', { reason: ' ' }, target, deps)).rejects.toThrow(
      'skip needs --reason.',
    )
    await expect(runLoopCommand('skip', { reason: 'docs only' }, target, deps)).resolves.toEqual({
      skipped: true,
      reason: 'docs only',
      review: 'https://example.test/skip',
      added: ['done'],
      removed: ['busy'],
      checkRun: { status: 'completed', url: 'https://example.test/check', via: 'check-run' },
    })
    expect(skipPullRequest).toHaveBeenLastCalledWith(
      expect.objectContaining({ headSha: expect.any(Function) }),
      labelIo,
      DEFAULT_LABELS,
      'docs only',
      undefined,
    )
  })

  it('passes the prepared head to skip and binds the check run to it', async () => {
    const { deps, run } = fakeDeps()
    await skipCommand({ reason: 'docs only' }, () => BOB, deps, 'p'.repeat(40))
    expect(skipPullRequest).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      'docs only',
      'p'.repeat(40),
    )
    expect(run.mock.calls.at(-1)?.[0]).toContain(`head_sha=${'h'.repeat(40)}`)
  })

  it('fails when the skip is posted but its check run cannot be completed', async () => {
    const { deps, run } = fakeDeps()
    run.mockRejectedValue(new Error('403'))
    await expect(runLoopCommand('skip', { reason: 'docs only' }, target, deps)).rejects.toThrow(
      'the skip review is posted, but its check run was not completed: 403',
    )
  })

  it('leaves the labels and check run alone when the skip review is refused', async () => {
    const { deps, run } = fakeDeps()
    vi.mocked(skipPullRequest).mockRejectedValueOnce(new Error('head moved'))
    await expect(runLoopCommand('skip', { reason: 'x' }, () => BOB, deps)).rejects.toThrow(
      'head moved',
    )
    expect(run).not.toHaveBeenCalled()
  })

  it('prepares into --out and requires it', async () => {
    const { deps, prepareIo } = fakeDeps()
    await expect(runLoopCommand('prepare', {}, target, deps)).rejects.toThrow(
      'prepare needs --out.',
    )
    await expect(runLoopCommand('prepare', { out: '/o' }, target, deps)).resolves.toEqual({
      headSha: 'h',
    })
    expect(prepareReview).toHaveBeenLastCalledWith(prepareIo, {
      out: '/o',
      earlier: expect.any(Function),
      reviewedBase: expect.any(Function),
      pillars: { disabled: [], extra: [] },
      values: DEFAULT_PLAN_VALUES,
    })
  })

  it('tells prepare about --force', async () => {
    const { deps, prepareIo } = fakeDeps()
    await runLoopCommand('prepare', { out: '/o', force: true }, target, deps)
    expect(prepareReview).toHaveBeenLastCalledWith(
      prepareIo,
      expect.objectContaining({ out: '/o', force: true }),
    )
  })

  it('plans with the pillars the config sets, and refuses when it leaves none to run', async () => {
    const { deps, prepareIo, configs } = fakeDeps()
    const set = (pillars: unknown) =>
      configs.mockReturnValue({
        ...NO_CONFIGS,
        byRepo: new Map([
          ['acme/widgets', parseRepoConfig(JSON.stringify({ pillars }), 'acme/widgets.json')],
        ]),
      })
    set({ disabled: ['history'] })
    await runLoopCommand('prepare', { out: '/o' }, target, deps)
    expect(prepareReview).toHaveBeenLastCalledWith(prepareIo, {
      out: '/o',
      earlier: expect.any(Function),
      reviewedBase: expect.any(Function),
      pillars: { disabled: ['history'], extra: [] },
      values: DEFAULT_PLAN_VALUES,
    })
    vi.mocked(prepareReview).mockClear()
    set({ disabled: ['rules', 'correctness', 'design', 'blast-radius', 'history'] })
    await expect(runLoopCommand('prepare', { out: '/o' }, target, deps)).rejects.toThrow(
      'every built-in pillar is disabled and no extra pillar runs in light reviews',
    )
    expect(prepareReview).not.toHaveBeenCalled()
  })

  it('passes effort and tree through to prepare', async () => {
    const { deps, prepareIo } = fakeDeps()
    await runLoopCommand(
      'prepare',
      { out: '/o', effort: 'high', tree: '/t', clones: '/c' },
      target,
      deps,
    )
    expect(prepareReview).toHaveBeenLastCalledWith(prepareIo, {
      out: '/o',
      earlier: expect.any(Function),
      reviewedBase: expect.any(Function),
      requested: 'high',
      tree: '/t',
      clones: '/c',
      pillars: { disabled: [], extra: [] },
      values: DEFAULT_PLAN_VALUES,
    })
    const badEffort = runLoopCommand('prepare', { out: '/o', effort: 'extreme' }, target, deps)
    await expect(badEffort).rejects.toThrow(/--effort must be one of/u)
  })

  it('resolves threads for the target repository', async () => {
    const { deps, run, runner } = fakeDeps()
    const resolved = runLoopCommand('resolve', { thread: ['T1', 'T2'] }, target, deps)
    await expect(resolved).resolves.toEqual({ resolved: ['T1', 'T2'] })
    expect(runner).toHaveBeenCalledWith('acme', 'widgets')
    expect(resolveThreads).toHaveBeenLastCalledWith(run, ['T1', 'T2'])
    await runLoopCommand('resolve', {}, target, deps)
    expect(resolveThreads).toHaveBeenLastCalledWith(run, [])
    await expect(runLoopCommand('post', {}, target, fakeDeps().deps)).resolves.toBeUndefined()
  })
})
