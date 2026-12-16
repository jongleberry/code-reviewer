import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ListedReview } from '../review/github.mts'
import { NO_CONFIGS, parseRepoConfig } from '../review/rules/config.mts'
import { runReviewCommand } from './command.mts'
import type { ReviewDeps } from './deps.mts'

const SHA = 'e'.repeat(40)
const PR = ['--repo', 'acme/widgets', '--pr', '4']

const marked = (verdict: string, effort: string): ListedReview => ({
  id: 1,
  url: 'https://example.test/r',
  body: `<!-- final-review sha=${SHA} verdict=${verdict} effort=${effort} -->`,
  author: 'bot',
})

type CheckRun = { id: number; slug: string; status: string; conclusion: string | null }

type World = {
  mode?: 'app' | 'gh'
  reviews: ListedReview[]
  /** The commit statuses of this reviewer's context at the head, as the API lists them. */
  statuses?: Array<{ id: number; state: string; login: string }>
  /** The check runs at the head, as the lookup returns them. */
  checkRuns?: CheckRun[]
  failLookup?: boolean
}

function statusDeps(world: World) {
  const runner = vi.fn(async (args: readonly string[]) => {
    if (world.failLookup === true) throw new Error('gh: Bad Gateway (HTTP 502)')
    const path = args.find((arg) => arg.includes('/commits/')) ?? ''
    if (path.includes('/statuses')) {
      return (world.statuses ?? []).map((status) => JSON.stringify(status)).join('\n')
    }
    return (world.checkRuns ?? [])
      .map((run) =>
        JSON.stringify({ ...run, url: 'u', title: null, summary: null, detailsUrl: null }),
      )
      .join('\n')
  })
  const deps = {
    authMode: () => world.mode ?? 'gh',
    checkInstallation: async () => undefined,
    authIdentity: async () => (world.mode === 'app' ? { login: 'rev-app[bot]' } : {}),
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    runner: () => runner,
    createIo: () => ({
      headSha: async () => SHA,
      descriptionHash: async () => 'd'.repeat(64),
      listReviews: async () => world.reviews,
      trustedAuthors: async () => new Set(['bot']),
    }),
  } as unknown as ReviewDeps
  return { deps, runner }
}

function capture() {
  const out: string[] = []
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk))
    return true
  })
  return out
}

afterEach(() => {
  vi.restoreAllMocks()
})

const SUCCESS = { id: 5, state: 'success', login: 'bot' }

describe('status under the gh login, from the commit status', () => {
  it.each([1, 2, 3])('keeps the approval after %i empty reply reviews', async (count) => {
    const out = capture()
    const replies = Array.from({ length: count }, (_, index) => ({
      id: index + 2,
      url: `https://example.test/replies/${index}`,
      body: '',
      author: 'bot',
    }))
    const { deps } = statusDeps({
      reviews: [marked('Approve', 'high'), ...replies],
      statuses: [SUCCESS],
    })
    await expect(runReviewCommand(['status', ...PR], deps)).resolves.toBe(0)
    expect(JSON.parse(out.join(''))).toMatchObject({ verdict: 'Approve', approved: true })
  })

  it('honors a later request for changes even with a successful status', async () => {
    const out = capture()
    const { deps } = statusDeps({
      reviews: [marked('Approve', 'high'), { ...marked('Request-Changes', 'high'), id: 2 }],
      statuses: [SUCCESS],
    })
    await expect(runReviewCommand(['status', ...PR], deps)).resolves.toBe(1)
    expect(JSON.parse(out.join(''))).toMatchObject({ verdict: 'Request-Changes', approved: false })
  })

  it('exits 0 for an approval whose own status is success, and 1 for no review', async () => {
    const out = capture()
    const done = statusDeps({ reviews: [marked('Approve', 'high')], statuses: [SUCCESS] })
    await expect(runReviewCommand(['status', ...PR], done.deps)).resolves.toBe(0)
    expect(JSON.parse(out.join(''))).toMatchObject({ approved: true, check: 'success' })
    expect(done.runner.mock.calls[0]?.[0].join(' ')).toContain(`commits/${SHA}/statuses`)
    const none = statusDeps({ reviews: [], statuses: [SUCCESS] })
    await expect(runReviewCommand(['status', ...PR], none.deps)).resolves.toBe(1)
  })

  it('does not approve while the newest status is pending, as a later claim leaves it', async () => {
    const out = capture()
    const world = {
      reviews: [marked('Approve', 'high')],
      statuses: [SUCCESS, { id: 9, state: 'pending', login: 'bot' }],
    }
    await expect(runReviewCommand(['status', ...PR], statusDeps(world).deps)).resolves.toBe(1)
    expect(JSON.parse(out.join(''))).toMatchObject({ approved: false, check: 'in_progress' })
  })

  it('ignores a success status that someone else wrote with the same context', async () => {
    const out = capture()
    const world = {
      reviews: [marked('Approve', 'high')],
      statuses: [{ id: 9, state: 'success', login: 'mallory' }],
    }
    await expect(runReviewCommand(['status', ...PR], statusDeps(world).deps)).resolves.toBe(1)
    expect(JSON.parse(out.join(''))).toMatchObject({ approved: false, check: 'none' })
  })

  it('never approves a Comment on a success status, nor an Approve with no status', async () => {
    const out = capture()
    const comment = { reviews: [marked('Comment', 'high')], statuses: [SUCCESS] }
    await expect(runReviewCommand(['status', ...PR], statusDeps(comment).deps)).resolves.toBe(1)
    out.length = 0
    const none = { reviews: [marked('Approve', 'high')] }
    await expect(runReviewCommand(['status', ...PR], statusDeps(none).deps)).resolves.toBe(1)
    expect(JSON.parse(out.join(''))).toMatchObject({ approved: false, check: 'none' })
  })

  it('exits 0 for a skipped head whose status is success, and 1 while a claim is open', async () => {
    const out = capture()
    const reviews = [marked('Skipped', 'low')]
    const done = { reviews, statuses: [SUCCESS] }
    await expect(runReviewCommand(['status', ...PR], statusDeps(done).deps)).resolves.toBe(0)
    expect(JSON.parse(out.join(''))).toMatchObject({ approved: false, skipped: true })
    out.length = 0
    const claimed = { reviews, statuses: [{ id: 6, state: 'pending', login: 'bot' }] }
    await expect(runReviewCommand(['status', ...PR], statusDeps(claimed).deps)).resolves.toBe(1)
    expect(JSON.parse(out.join(''))).toMatchObject({ skipped: false })
  })

  it('fails closed with the reason when the lookup errors', async () => {
    const out = capture()
    const world = { reviews: [marked('Approve', 'high')], failLookup: true }
    await expect(runReviewCommand(['status', ...PR], statusDeps(world).deps)).resolves.toBe(1)
    const printed = JSON.parse(out.join('')) as { approved: boolean; check: string }
    expect(printed.approved).toBe(false)
    expect(printed.check).toMatch(/^unreadable: .*502/u)
  })
})

describe('status under the App, from the check run', () => {
  const run = (over: Partial<CheckRun> = {}): CheckRun => ({
    id: 3,
    slug: 'rev-app',
    status: 'completed',
    conclusion: 'success',
    ...over,
  })

  it('approves on the newest own check run completed with success', async () => {
    const out = capture()
    const world = { mode: 'app' as const, reviews: [marked('Approve', 'high')], checkRuns: [run()] }
    await expect(runReviewCommand(['status', ...PR], statusDeps(world).deps)).resolves.toBe(0)
    expect(JSON.parse(out.join(''))).toMatchObject({ approved: true, check: 'success' })
  })

  it('does not approve while a newer claim holds an open run, or on another App run', async () => {
    capture()
    const reopened = {
      mode: 'app' as const,
      reviews: [marked('Approve', 'high')],
      checkRuns: [run(), run({ id: 8, status: 'in_progress', conclusion: null })],
    }
    await expect(runReviewCommand(['status', ...PR], statusDeps(reopened).deps)).resolves.toBe(1)
    const other = {
      mode: 'app' as const,
      reviews: [marked('Approve', 'high')],
      checkRuns: [run({ slug: 'other-app' })],
    }
    await expect(runReviewCommand(['status', ...PR], statusDeps(other).deps)).resolves.toBe(1)
  })

  it('exits 0 for a skipped head whose check run is skipped', async () => {
    const out = capture()
    const world = {
      mode: 'app' as const,
      reviews: [marked('Skipped', 'low')],
      checkRuns: [run({ conclusion: 'skipped' })],
    }
    await expect(runReviewCommand(['status', ...PR], statusDeps(world).deps)).resolves.toBe(0)
    expect(JSON.parse(out.join(''))).toMatchObject({ skipped: true, check: 'skipped' })
  })
})

describe('status with an invalid config', () => {
  it('stops with the file and key, as every command does, instead of reading the default check', async () => {
    const out = capture()
    const err: string[] = []
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      err.push(String(chunk))
      return true
    })
    const { deps } = statusDeps({ reviews: [marked('Approve', 'high')], statuses: [SUCCESS] })
    const { problems } = parseRepoConfig('{"checkRun":null}', 'acme.json', 'owner')
    expect(problems).not.toEqual([])
    ;(deps as unknown as { configs: () => unknown }).configs = () => ({ ...NO_CONFIGS, problems })
    await expect(runReviewCommand(['status', ...PR], deps)).resolves.toBe(2)
    expect(out).toEqual([])
    expect(err.join('')).toContain('acme.json')
    expect(err.join('')).toContain('checkRun')
  })
})
