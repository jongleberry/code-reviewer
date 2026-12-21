import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

import { createGhReviewIo, ReviewRejectedError } from './github.mts'
import { PendingCheckError, PendingReviewError } from './github-failure.mts'
import { descriptionHash } from './markers.mts'
import { assertPullTarget } from './target.mts'

const target = { repo: 'acme/widgets', pr: 7 }

function setup(responses: string[] = []) {
  const calls: string[][] = []
  const run = vi.fn(async (args: string[]) => {
    calls.push(args)
    return responses.shift() ?? ''
  })
  return { calls, run, io: createGhReviewIo(target, run) }
}

const VIEW = (headRefOid: string, labels: string[]) =>
  JSON.stringify({ headRefOid, labels: labels.map((name) => ({ name })) })

const review = { event: 'COMMENT' as const, commit_id: 'x', body: 'b', comments: [] }

describe('assertPullTarget', () => {
  it('validates repo and pr', () => {
    expect(() => assertPullTarget(target)).not.toThrow()
    expect(() => assertPullTarget({ repo: 'nope', pr: 1 })).toThrow('--repo must be owner/name.')
    expect(() => assertPullTarget({ repo: 'a/b', pr: 0 })).toThrow(
      '--pr must be a positive integer.',
    )
    expect(() => assertPullTarget({ repo: 'a/b', pr: 1.5 })).toThrow(
      '--pr must be a positive integer.',
    )
    expect(() => createGhReviewIo({ repo: 'x', pr: 1 }, vi.fn())).toThrow('--repo')
  })
})

describe('createGhReviewIo', () => {
  it('reads whether the pull request has merged', async () => {
    const { io, calls } = setup(['true\n', 'false\n'])
    await expect(io.isMerged()).resolves.toBe(true)
    await expect(io.isMerged()).resolves.toBe(false)
    expect(calls[0]).toEqual(['api', 'repos/acme/widgets/pulls/7', '--jq', '.merged'])
  })

  it('reads the head sha', async () => {
    const { io, calls } = setup([VIEW('abc123', [])])
    await expect(io.headSha()).resolves.toBe('abc123')
    expect(calls[0]).toEqual([
      'pr',
      'view',
      '7',
      '-R',
      'acme/widgets',
      '--json',
      'headRefOid,labels,title,body',
    ])
  })

  it('hashes the title and description from the same read as the head', async () => {
    const { io, calls } = setup([
      JSON.stringify({ headRefOid: 'abc123', labels: [], title: 'T', body: 'B' }),
      JSON.stringify({ headRefOid: 'abc123', labels: [] }),
    ])
    await expect(io.descriptionHash()).resolves.toBe(descriptionHash('T', 'B'))
    expect(calls).toHaveLength(1)
    await expect(io.descriptionHash()).resolves.toBe(descriptionHash('', ''))
  })

  it('reads the head and the description once when both are asked together, and again later', async () => {
    const { io, calls } = setup([VIEW('abc123', []), VIEW('def456', [])])
    const [head, hash] = await Promise.all([io.headSha(), io.descriptionHash()])
    expect([head, hash, calls.length]).toEqual(['abc123', descriptionHash('', ''), 1])
    // A later guard against a moved head is not served from the earlier read.
    await expect(io.headSha()).resolves.toBe('def456')
    expect(calls).toHaveLength(2)
  })

  it('reads again after a failed read', async () => {
    const run = vi
      .fn<(args: string[]) => Promise<string>>()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(VIEW('abc123', []))
    const io = createGhReviewIo(target, run)
    await expect(io.headSha()).rejects.toThrow('down')
    await expect(io.headSha()).resolves.toBe('abc123')
  })

  it('reads the diff', async () => {
    const { io, calls } = setup(['@@ -1 +1 @@\n'])
    await expect(io.diff()).resolves.toBe('@@ -1 +1 @@\n')
    expect(calls[0]).toEqual(['pr', 'diff', '7', '-R', 'acme/widgets', '--color', 'never'])
  })

  it('lists files', async () => {
    const { io, calls } = setup(['[{"filename":"a.ts","patch":"@@ -1 +1 @@\\n+x\\n"}]'])
    await expect(io.listFiles()).resolves.toEqual([
      { filename: 'a.ts', patch: '@@ -1 +1 @@\n+x\n' },
    ])
    expect(calls[0]).toEqual(['api', '--paginate', 'repos/acme/widgets/pulls/7/files?per_page=100'])
  })

  it('reads the file list once per head when a memory is shared, and again for another head', async () => {
    const calls: string[][] = []
    const run = vi.fn(async (args: string[]) => {
      calls.push(args)
      return '[{"filename":"a.ts"}]'
    })
    const files = new Map()
    const one = createGhReviewIo(target, run, undefined, { files })
    const two = createGhReviewIo(target, run, undefined, { files })
    await one.listFiles('a'.repeat(40))
    await two.listFiles('a'.repeat(40))
    expect(calls).toHaveLength(1)
    await two.listFiles('b'.repeat(40))
    await two.listFiles()
    await two.listFiles()
    expect(calls).toHaveLength(4)
  })

  it('does not keep a failed file list read', async () => {
    const run = vi.fn(async () => '[]')
    run.mockRejectedValueOnce(new Error('boom'))
    const io = createGhReviewIo(target, run, undefined, { files: new Map() })
    await expect(io.listFiles('a'.repeat(40))).rejects.toThrow('boom')
    await expect(io.listFiles('a'.repeat(40))).resolves.toEqual([])
  })

  it('lists reviews with authors decoded from json lines', async () => {
    const { io, calls } = setup([
      '{"id":1,"url":"https://example.test/1","body":"one\\ntwo","author":"bot"}\n\n  {"id":2,"url":"https://example.test/2","body":"three","author":null}  \n',
    ])
    await expect(io.listReviews()).resolves.toEqual([
      { id: 1, url: 'https://example.test/1', body: 'one\ntwo', author: 'bot' },
      { id: 2, url: 'https://example.test/2', body: 'three', author: null },
    ])
    expect(calls[0]?.slice(-2)).toEqual([
      '-q',
      '.[] | {id, url: .html_url, body, author: .user.login} | @json',
    ])
  })

  it('lists reviews that request changes or approve, and dismisses one with a message', async () => {
    const row = '{"id":9,"body":"b","state":"APPROVED","author":"bot[bot]"}\n'
    const { io, calls } = setup([row, ''])
    await expect(io.standingReviews()).resolves.toEqual([
      { id: 9, body: 'b', state: 'APPROVED', author: 'bot[bot]' },
    ])
    expect(calls[0]?.at(-1)).toContain('.state == "CHANGES_REQUESTED" or .state == "APPROVED"')
    await io.dismissReview(9, 'Superseded.')
    expect(calls[1]).toEqual([
      'api',
      '--method',
      'PUT',
      'repos/acme/widgets/pulls/7/reviews/9/dismissals',
      '-f',
      'message=Superseded.',
    ])
  })

  it('resolves trusted authors from the viewer and the allowlist', async () => {
    const { io, calls } = setup(['{"data":{"viewer":{"login":"Me"}}}'])
    await expect(io.trustedAuthors()).resolves.toEqual(new Set(['me']))
    expect(calls[0]?.join(' ')).toContain('viewer')
  })

  it('posts a review from a temp file and cleans it up', async () => {
    let file = ''
    let content = ''
    const run = vi.fn(async (args: string[]) => {
      if (!args.includes('--input')) return ''
      file = args[args.indexOf('--input') + 1] as string
      content = readFileSync(file, 'utf8')
      return ' https://example.test/r \n'
    })
    const io = createGhReviewIo(target, run)
    await expect(io.postReview(review)).resolves.toBe('https://example.test/r')
    expect(JSON.parse(content)).toEqual(review)
    expect(existsSync(file)).toBe(false)
    expect(run.mock.calls[1]?.[0].slice(0, 4)).toEqual([
      'api',
      '--method',
      'POST',
      'repos/acme/widgets/pulls/7/reviews',
    ])
  })

  it('reads the pull request author, and none when GitHub reports none', async () => {
    const run = vi.fn(async () => 'dev[bot]\n')
    await expect(createGhReviewIo(target, run).pullAuthor()).resolves.toBe('dev[bot]')
    expect(run).toHaveBeenCalledWith(['api', 'repos/acme/widgets/pulls/7', '-q', '.user.login'])
    await expect(createGhReviewIo(target, async () => '\n').pullAuthor()).resolves.toBeUndefined()
  })

  it('reports a 422 as a rejected review and other failures as they are', async () => {
    const io = createGhReviewIo(target, async (args) => {
      if (!args.includes('--input')) return ''
      throw Object.assign(new Error('Command failed: gh api'), {
        stderr: 'gh: Unprocessable Entity (HTTP 422)\n  second   line',
      })
    })
    await expect(io.postReview(review)).rejects.toThrow(ReviewRejectedError)
    await expect(io.postReview(review)).rejects.toThrow(
      'GitHub rejected the review (HTTP 422): gh: Unprocessable Entity (HTTP 422)',
    )
    const long = createGhReviewIo(target, async (args) => {
      if (!args.includes('--input')) return ''
      throw new Error(`HTTP 422 ${'x'.repeat(500)}`)
    })
    const bounded = await long.postReview(review).catch((error: Error) => error.message)
    expect(bounded.slice('GitHub rejected the review (HTTP 422): '.length)).toHaveLength(300)
    expect(bounded).toMatch(/…$/u)
    const silent = createGhReviewIo(target, async (args) => {
      if (!args.includes('--input')) return ''
      throw new Error('Command failed: HTTP 422')
    })
    await expect(silent.postReview(review)).rejects.toThrow('HTTP 422): no message')
    const other = createGhReviewIo(target, async (args) => {
      if (!args.includes('--input')) return ''
      throw new Error('HTTP 500')
    })
    await expect(other.postReview(review)).rejects.not.toBeInstanceOf(ReviewRejectedError)
    const notAnError = createGhReviewIo(target, async (args) =>
      args.includes('--input') ? Promise.reject('plain') : '',
    )
    await expect(notAnError.postReview(review)).rejects.toBe('plain')
  })

  it('cleans up the temp file when gh fails', async () => {
    let file = ''
    const io = createGhReviewIo(target, async (args) => {
      if (!args.includes('--input')) return ''
      file = args[args.indexOf('--input') + 1] as string
      throw new Error('gh failed')
    })
    await expect(io.postReview(review)).rejects.toThrow('gh failed')
    expect(existsSync(file)).toBe(false)
  })

  it('posts nothing when a review of this identity is pending, and names it', async () => {
    const run = vi.fn(async (args: string[]) => (args.includes('--input') ? 'posted' : '\n9001\n'))
    const error = await createGhReviewIo(target, run)
      .postReview(review)
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PendingReviewError)
    expect(error).not.toBeInstanceOf(ReviewRejectedError)
    expect((error as PendingReviewError).message).toContain('id 9001')
    expect((error as PendingReviewError).message).toContain('A person must submit or delete it')
    expect(run).toHaveBeenCalledOnce()
    expect(run.mock.calls[0]?.[0].join(' ')).toContain('PENDING')
  })

  it('posts nothing, and says so, when the pending-review check cannot read the reviews', async () => {
    const run = vi.fn(async (args: string[]) => {
      if (args.includes('--input')) return 'posted'
      throw Object.assign(new Error('Command failed: gh api'), {
        stderr: 'gh: Bad Gateway (HTTP 502)',
      })
    })
    const error = await createGhReviewIo(target, run)
      .postReview(review)
      .catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PendingCheckError)
    expect((error as Error).message).toBe(
      'Could not check for a pending review before posting (gh: Bad Gateway (HTTP 502)), so no review was posted.',
    )
    expect(run).toHaveBeenCalledOnce()
  })

  it('defaults to the gh runner', () => {
    expect(createGhReviewIo(target, vi.fn())).toHaveProperty('headSha')
  })
})
