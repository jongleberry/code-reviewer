import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NO_CONFIGS } from '../review/rules/config.mts'
import { REQUESTED, labelEvent, result, setup } from '../wait/wait-fake-io.mts'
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
  const fake = setup({
    stateDir: dir,
    labels: [REQUESTED],
    calls: [result([labelEvent(4, { sender: { login: 'reviewer' } })])],
  })
  fake.waitOptions.own = new Set(['reviewer'])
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
    createIo: () => ({ trustedAuthors: async () => new Set(['reviewer']) }),
    createLoginLabelIo: () => ({ add, remove: async () => undefined }),
  } as unknown as ReviewDeps
  return { deps, add, waits: () => wait(fake.waitOptions, fake.deps, fake.run) }
}

describe('final-review request and the wait handler', () => {
  it.each([false, true])(
    'lets the reviewer own label event through, once (label already on: %s)',
    async (labelOn) => {
      const { deps, waits } = start({ labelOn, mode: 'gh' })
      await expect(
        runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps),
      ).resolves.toBe(0)
      const out = await waits()
      expect(out).toMatchObject({ outcome: 'work', requests: [{ repo: 'acme/widgets', pr: 4 }] })
    },
  )

  it('leaves no record when the label call fails, so the event is dropped', async () => {
    const { deps, waits } = start({ labelOn: false, mode: 'gh', addFails: true })
    await expect(
      runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps),
    ).resolves.toBe(1)
    const out = await waits()
    expect(out.requests).toEqual([])
    expect(out.dropped).toEqual({ 'own label change': 1 })
  })

  it('writes no record under App auth, where the gh login is not the reviewer', async () => {
    const { deps, waits } = start({ labelOn: false, mode: 'app' })
    await runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps)
    expect((await waits()).dropped).toEqual({ 'own label change': 1 })
  })
})

describe('final-review request failing under App auth', () => {
  it('reports the failure without a record to clear', async () => {
    const { deps } = start({ labelOn: false, mode: 'app', addFails: true })
    await expect(
      runReviewCommand(['final-review', 'request', 'acme/widgets#4'], deps),
    ).resolves.toBe(1)
  })
})
