import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { takeRequeue } from '../review/requeue-record.mts'
import { NO_CONFIGS } from '../review/rules/config.mts'
import { APP, repo, REQUESTED, labelEvent, result, setup } from '../wait/wait-fake-io.mts'
import { wait } from '../wait/wait.mts'
import { runReviewCommand } from './command.mts'
import type { ReviewDeps } from './deps.mts'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(`${tmpdir()}/final-review-wait-`)
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
})

afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

/** The pull request as GitHub reports it: the request label on or off, no review. */
const graphql = (labelOn: boolean) =>
  JSON.stringify({
    data: {
      repository: {
        pullRequest: {
          state: 'OPEN',
          headRefOid: 'a'.repeat(40),
          labels: { nodes: labelOn ? [{ name: REQUESTED }] : [] },
          reviews: { nodes: [] },
        },
      },
    },
  })

/** `final-review request` and the `wait` that follows it share one state directory. */
function start(options: { labelOn: boolean; mode: 'gh' | 'app'; addFails?: boolean }) {
  const login = options.mode === 'app' ? APP : 'requester'
  const fake = setup({
    stateDir: dir,
    labels: [REQUESTED],
    calls: [
      result([
        ...(options.labelOn ? [labelEvent(4)] : []),
        labelEvent(4, { sender: { login: 'requester' } }),
      ]),
    ],
  })
  fake.waitOptions.own = new Set([login])
  const add = vi.fn(async () => {
    if (options.addFails === true) throw new Error('HTTP 500')
  })
  const deps = {
    authMode: () => options.mode,
    checkInstallation: async () => undefined,
    authIdentity: async () => ({ login: 'reviewer[bot]' }),
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    tracker: fake.deps.tracker,
    runner: () => async () => graphql(options.labelOn),
    createIo: () => ({ trustedAuthors: async () => new Set([login]) }),
    createLoginLabelIo: () => ({ add, remove: async () => undefined }),
  } as unknown as ReviewDeps
  return { deps, add, waits: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

describe('final-review request and the wait handler', () => {
  it.each([false, true])(
    'keeps automatic posting for the gh requester (older label from another user: %s)',
    async (labelOn) => {
      const { deps, waits } = start({ labelOn, mode: 'gh' })
      await expect(
        runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps),
      ).resolves.toBe(0)
      const out = await waits()
      expect(out).toMatchObject({ outcome: 'work', requests: [{ repo: 'acme/widgets', pr: 4 }] })
      expect(out.requests[0]?.post).toBeUndefined()
    },
  )

  it('consumes the gh login event under App auth before a later bot restoration', async () => {
    const { deps, waits } = start({ labelOn: false, mode: 'app' })
    await runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps)
    const tracker = deps.tracker()
    expect(takeRequeue({ ...tracker, write: vi.fn() }, { repo, pr: 4 })).toBe(true)
    const out = await waits()
    expect(out).toMatchObject({ outcome: 'work', requests: [{ repo, pr: 4 }] })
    expect(out.dropped).toEqual({})
    expect(out.requests[0]?.post).toBeUndefined()
    const restored = setup({
      stateDir: dir,
      labels: [REQUESTED],
      calls: [result([labelEvent(4, { sender: { login: APP } })])],
    })
    const next = await wait(restored.waitOptions, restored.deps, restored.run)
    expect(next.requests).toMatchObject([{ repo, pr: 4, post: 'hold' }])
  })

  it.each(['gh', 'app'] as const)(
    'clears the record when adding the label fails under %s',
    async (mode) => {
      const { deps } = start({ labelOn: false, mode, addFails: true })
      await expect(
        runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps),
      ).resolves.toBe(1)
      expect(takeRequeue(deps.tracker(), { repo, pr: 4 })).toBe(false)
    },
  )
})
