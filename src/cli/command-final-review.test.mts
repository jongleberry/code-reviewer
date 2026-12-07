import { afterEach, describe, expect, it, vi } from 'vitest'

import { NO_CONFIGS } from '../review/rules/config.mts'
import { runReviewCommand } from './command.mts'
import type { ReviewDeps } from './deps.mts'

const HEAD = 'a'.repeat(40)
const OLD = 'b'.repeat(40)

type Pull = {
  state?: string
  labels?: string[]
  reviews?: Array<{ state: string; login: string | null; oid: string | null }>
}

function graphql(pull: Pull | null | 'fail') {
  if (pull === 'fail') throw new Error('boom')
  return JSON.stringify({
    data: {
      repository: {
        pullRequest:
          pull === null
            ? null
            : {
                state: pull.state ?? 'OPEN',
                headRefOid: HEAD,
                labels: { nodes: (pull.labels ?? []).map((name) => ({ name })) },
                reviews: {
                  nodes: (pull.reviews ?? []).map((review) => ({
                    state: review.state,
                    author: review.login === null ? null : { login: review.login },
                    commit: review.oid === null ? null : { oid: review.oid },
                  })),
                },
              },
      },
    },
  })
}

function setup(pulls: Record<number, Pull | null | 'fail'>, trusted = new Set(['bot'])) {
  const calls: string[] = []
  const run = vi.fn(async (args: string[]) => {
    const pr = Number(args.at(-1)?.replace('pr=', ''))
    return graphql(pulls[pr] ?? null)
  })
  const deps = {
    authMode: () => 'gh',
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    runner: vi.fn(() => run),
    createIo: () => ({ trustedAuthors: async () => trusted }),
    createLabelIo: (target: { repo: string; pr: number }) => ({
      add: async (names: string[]) => void calls.push(`add ${target.pr} ${names.join(',')}`),
      remove: async (name: string) => void calls.push(`remove ${target.pr} ${name}`),
    }),
  } as unknown as ReviewDeps
  return { deps, calls, run }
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

const BOT_REVIEW = { state: 'APPROVED', login: 'bot', oid: HEAD }

describe('final-review request', () => {
  it('requests, re-requests, and skips reviewed and closed pull requests in one call', async () => {
    const out = capture()
    const { deps, calls, run } = setup({
      1: {},
      2: { labels: ['final-review:requested'] },
      3: { reviews: [{ state: 'COMMENTED', login: 'bot', oid: HEAD }, BOT_REVIEW] },
      4: { state: 'MERGED' },
      5: { state: 'CLOSED' },
      6: {
        labels: ['final-review:requested'],
        reviews: [
          { state: 'APPROVED', login: 'bot', oid: OLD },
          { state: 'APPROVED', login: 'someone', oid: HEAD },
          { state: 'PENDING', login: 'bot', oid: HEAD },
          { state: 'DISMISSED', login: 'bot', oid: HEAD },
          { state: 'APPROVED', login: null, oid: HEAD },
          { state: 'APPROVED', login: 'bot', oid: null },
        ],
      },
    })
    const code = await runReviewCommand(
      [
        'final-review',
        'request',
        'acme/w#1',
        'https://github.com/acme/w/pull/2',
        'acme/w#3',
        'acme/w#4',
        'acme/w#5',
        'acme/w#6',
      ],
      deps,
    )
    expect(code).toBe(0)
    expect(out.join('').trim().split('\n')).toEqual([
      'acme/w#1 requested',
      'acme/w#2 re-requested',
      `acme/w#3 already reviewed ${HEAD} (APPROVED)`,
      'acme/w#4 skipped, merged',
      'acme/w#5 skipped, closed',
      'acme/w#6 re-requested',
    ])
    // Pull requests run side by side; within one, the removal comes before the add.
    const forPull = (pr: number) => calls.filter((call) => call.split(' ')[1] === String(pr))
    expect(forPull(1)).toEqual(['add 1 final-review:requested'])
    expect(forPull(2)).toEqual(['remove 2 final-review:requested', 'add 2 final-review:requested'])
    expect(forPull(6)).toEqual(['remove 6 final-review:requested', 'add 6 final-review:requested'])
    expect(calls).toHaveLength(5)
    expect(run).toHaveBeenCalledTimes(6)
  })

  it('processes the rest and exits 1 when a reference or a read fails', async () => {
    const out = capture()
    const { deps, calls } = setup({ 1: {}, 2: null, 3: 'fail' })
    const code = await runReviewCommand(
      ['final-review', 'request', '--json', 'acme/w#1', 'nope', 'acme/w#2', 'acme/w#3'],
      deps,
    )
    expect(code).toBe(1)
    expect(calls).toEqual(['add 1 final-review:requested'])
    const results = JSON.parse(out.join('')) as Array<Record<string, unknown>>
    expect(results.map((result) => result.outcome)).toEqual([
      'requested',
      'error',
      'error',
      'error',
    ])
    expect(results[0]).toMatchObject({ pr: 'acme/w#1', headSha: HEAD, labelOn: false })
    expect(results[1]?.message).toContain('not owner/repo#N')
    expect(results[2]?.message).toContain('pull request not found')
    expect(results[3]?.message).toContain('boom')
  })

  it('stops before any change when the reviewer identity is unknown', async () => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const { deps, calls } = setup({ 1: {} }, new Set())
    await expect(runReviewCommand(['final-review', 'request', 'acme/w#1'], deps)).resolves.toBe(2)
    expect(String(err.mock.calls[0]?.[0])).toContain('reviewer identity is unknown')
    expect(calls).toEqual([])
  })

  it('takes bare numbers with --repo and prints nothing to change for no valid reference', async () => {
    const out = capture()
    const { deps, calls } = setup({ 7: {} })
    await expect(
      runReviewCommand(['final-review', 'request', '--repo', 'acme/w', '#7'], deps),
    ).resolves.toBe(0)
    expect(out.join('')).toBe('acme/w#7 requested\n')
    expect(calls).toEqual(['add 7 final-review:requested'])
    out.length = 0
    await expect(runReviewCommand(['final-review', 'request', '7'], deps)).resolves.toBe(1)
    expect(out.join('')).toContain('needs --repo')
  })
})

describe('final-review withdraw and status', () => {
  it('withdraws without reading the pull request', async () => {
    const out = capture()
    const { deps, calls, run } = setup({})
    await expect(
      runReviewCommand(['final-review', 'withdraw', 'acme/w#1', 'acme/w#2'], deps),
    ).resolves.toBe(0)
    expect(out.join('')).toBe('acme/w#1 withdrawn\nacme/w#2 withdrawn\n')
    expect(calls).toEqual(['remove 1 final-review:requested', 'remove 2 final-review:requested'])
    expect(run).not.toHaveBeenCalled()
  })

  it('reports the head, the label and the bot review, and changes nothing', async () => {
    const out = capture()
    const { deps, calls } = setup({
      1: {
        labels: ['final-review:requested'],
        reviews: [BOT_REVIEW, { state: 'DISMISSED', login: 'bot', oid: HEAD }],
      },
      2: { state: 'CLOSED', reviews: [{ state: 'DISMISSED', login: 'bot', oid: HEAD }] },
    })
    await expect(
      runReviewCommand(['final-review', 'status', 'acme/w#1', 'acme/w#2'], deps),
    ).resolves.toBe(0)
    expect(out.join('')).toBe(
      `acme/w#1 head ${HEAD} label on reviewed APPROVED\nacme/w#2 head ${HEAD} label off reviewed no\n`,
    )
    expect(calls).toEqual([])
  })
})

describe('final-review usage', () => {
  it('rejects an unknown action and a missing pull request', async () => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const { deps } = setup({})
    await expect(runReviewCommand(['final-review', 'bogus', 'acme/w#1'], deps)).resolves.toBe(2)
    await expect(runReviewCommand(['final-review', 'request'], deps)).resolves.toBe(2)
    expect(String(err.mock.calls[0]?.[0])).toContain('usage: code-reviewer final-review')
    expect(String(err.mock.calls[1]?.[0])).toContain('give at least one pull request')
  })
})
