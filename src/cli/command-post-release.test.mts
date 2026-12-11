import { describe, expect, it } from 'vitest'

import type { ReviewIo } from '../review/index.mts'
import { NO_CONFIGS } from '../review/rules/config.mts'
import type { TrackerIo } from '../tracker/types.mts'
import { postAndRelease, postCommand } from './command-post.mts'
import type { ReviewDeps } from './deps.mts'

const SHA = 'e'.repeat(40)
const PULL = { repo: 'acme/widgets', pr: 4 }
const INPUT = '/run/review.json'
const HELD = JSON.stringify({ rules: ['cut-short', 'flagged'], reviewId: 'review-1' })

function fakeIo(): ReviewIo {
  const posted: Array<{ id: number; url: string; body: string; author: string }> = []
  return {
    headSha: async () => SHA,
    listFiles: async () => [],
    listReviews: async () => [...posted],
    trustedAuthors: async () => new Set(['bot']),
    pullAuthor: async () => 'dev',
    standingReviews: async () => [],
    postReview: async (review: { body: string }) => {
      const url = 'https://example.test/r'
      posted.push({ id: 7, url, body: review.body, author: 'bot' })
      return url
    },
  } as unknown as ReviewIo
}

/** A tracker kept in memory, with `held.json` beside the input when `held` is given. */
function setup(held?: string, failRelease?: unknown) {
  const files = new Map<string, string>()
  if (held !== undefined) files.set('/run/held.json', held)
  const tracker: TrackerIo = {
    dir: '/state',
    read: (path) => files.get(path),
    append: (path, text) => {
      if (failRelease !== undefined && path.endsWith('released.jsonl')) throw failRelease
      files.set(path, `${files.get(path) ?? ''}${text}`)
    },
    write: (path, text) => void files.set(path, text),
    now: () => new Date('2026-05-06T07:08:09.000Z'),
  }
  const deps = {
    authMode: () => 'gh',
    configs: () => NO_CONFIGS,
    targetConfig: async () => ({ config: undefined, problems: [] }),
    createIo: () => fakeIo(),
    createLabelIo: () => ({ labels: async () => [], add: async () => {}, remove: async () => {} }),
    readFile: () => JSON.stringify({ findings: [], reviewId: 'review-1' }),
    writeFile: () => undefined,
    runner: () => async () => '',
    tracker: () => tracker,
  } as unknown as ReviewDeps
  return { files, deps }
}

const values = { 'head-sha': SHA, input: INPUT }

describe('a person posting a held run', () => {
  it('appends a record of the carried rules', async () => {
    const { files, deps } = setup(HELD)
    await postAndRelease(values, PULL, deps)
    const lines = (files.get('/state/released.jsonl') ?? '').trim().split('\n')
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      {
        repo: 'acme/widgets',
        pr: 4,
        head: SHA,
        rules: ['cut-short'],
        postedAt: '2026-05-06T07:08:09.000Z',
      },
    ])
  })

  it('releases nothing when the posted review is not the one that was held', async () => {
    const { files, deps } = setup(HELD)
    deps.readFile = () => JSON.stringify({ findings: [], reviewId: 'review-2' })
    await postAndRelease(values, PULL, deps)
    expect(files.has('/state/released.jsonl')).toBe(false)
  })

  it("releases nothing when the review that landed is another invocation's draft of the head", async () => {
    const { files, deps } = setup(HELD)
    const io = fakeIo()
    const listed: Array<{ id: number; url: string; body: string; author: string }> = []
    io.listReviews = async () => [...listed]
    let first = true
    io.postReview = async (review) => {
      // Another `post` of a different draft lands first; this one's own submission fails transiently.
      if (first) {
        first = false
        const body = review.body.replaceAll('review-1', 'review-2')
        listed.push({ id: 8, url: 'https://example.test/other', body, author: 'bot' })
        throw new Error('HTTP 502: Bad Gateway')
      }
      throw new Error('the retry must not run once a review of this part is found')
    }
    deps.createIo = () => io
    const printed = await postAndRelease(values, PULL, deps)
    expect(printed).toMatchObject({ urls: ['https://example.test/other'] })
    expect(files.has('/state/released.jsonl')).toBe(false)
  })

  it('records the release on a rerun when the first post could not read its review back', async () => {
    const { files, deps } = setup(HELD)
    const io = fakeIo()
    const list = io.listReviews.bind(io)
    const post = io.postReview.bind(io)
    let failNext = false
    io.listReviews = async () => {
      if (!failNext) return list()
      failNext = false
      throw new Error('HTTP 502: Bad Gateway')
    }
    io.postReview = async (review) => {
      failNext = true
      return post(review)
    }
    deps.createIo = () => io
    await postAndRelease(values, PULL, deps)
    expect(files.has('/state/released.jsonl')).toBe(false)
    const again = await postAndRelease(values, PULL, deps)
    expect(again).toMatchObject({ outcome: 'noop', reason: 'review already posted' })
    expect(files.get('/state/released.jsonl')).toContain('"rules":["cut-short"]')
  })

  it('uses the review id of the file that was posted, not of a later read of it', async () => {
    const { files, deps } = setup(HELD)
    let reads = 0
    // A forced rerun rewrites the input with a new review while the post is in flight.
    deps.readFile = () =>
      JSON.stringify({ findings: [], reviewId: reads++ === 0 ? 'review-2' : 'review-1' })
    await postAndRelease(values, PULL, deps)
    expect(files.has('/state/released.jsonl')).toBe(false)
  })

  it('releases from the held.json read before the post, not one a rerun wrote during it', async () => {
    const { files, deps } = setup(HELD)
    const io = fakeIo()
    const postReview = io.postReview.bind(io)
    // A forced rerun of the same head replaces held.json while the post is in flight.
    io.postReview = async (review) => {
      files.set('/run/held.json', JSON.stringify({ ...JSON.parse(HELD), reviewId: 'review-2' }))
      return postReview(review)
    }
    deps.createIo = () => io
    await postAndRelease(values, PULL, deps)
    expect(files.get('/state/released.jsonl')).toContain('"rules":["cut-short"]')
  })

  it.each([
    ['an error', new Error('disk full'), 'disk full'],
    ['a thrown string', 'no space', 'no space'],
  ])('reports %s writing the record beside the post, and still posts', async (_, thrown, why) => {
    const { deps } = setup(HELD, thrown)
    const printed = await postAndRelease(values, PULL, deps)
    expect(printed).toMatchObject({
      verdict: 'Approve',
      releaseProblem: `the release of the held rules could not be recorded: ${why}`,
    })
  })

  it('appends nothing for a dry run, a run that never held, or the plain postCommand', async () => {
    const dry = setup(HELD)
    await postAndRelease({ ...values, 'dry-run': true }, PULL, dry.deps)
    const plain = setup()
    await postAndRelease(values, PULL, plain.deps)
    const automatic = setup(HELD)
    await postCommand(values, PULL, automatic.deps)
    for (const { files } of [dry, plain, automatic]) {
      expect(files.has('/state/released.jsonl')).toBe(false)
    }
  })
})
