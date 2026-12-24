import { setImmediate } from 'node:timers/promises'
import { PossibleSecret } from './secrets.mts'
import { describe, expect, it, vi } from 'vitest'

import type { SanitizedReview } from '../review-payload/index.mts'
import { ReviewError, type ReviewInput } from './finding.mts'
import { HeadMovedError } from './head-moved.mts'
import { ReviewRejectedError, type ListedReview } from './github.mts'
import { postReviews } from './submit.mts'
import { postFinalReview } from './post.mts'
import { fakeIo, input, SHA, withQuestion } from './post-fake-io.mts'
import { reviewStatus, settle } from './status.mts'
import { reviewMarker, type Verdict } from './render.mts'

const OTHER = 'd'.repeat(40)

type ReviewIoPost = (review: SanitizedReview) => Promise<string>

const asReviews = (bodies: string[], author: string | null = 'bot'): ListedReview[] =>
  bodies.map((body, at) => ({ id: at + 1, url: `https://example.test/r/${at + 1}`, body, author }))

/** A pull request that already holds `seed`, plus whatever is posted to it. */
function withSeed(seed: ListedReview[]) {
  const io = fakeIo()
  const kept = io.listReviews.getMockImplementation() as () => Promise<ListedReview[]>
  io.listReviews.mockImplementation(async () => [...seed, ...(await kept())])
  return io
}

describe('postFinalReview', () => {
  it('rejects malformed SHAs and a moved head', async () => {
    await expect(postFinalReview(fakeIo(), input(), 'ABC')).rejects.toThrow(ReviewError)
    await expect(postFinalReview(fakeIo(), input(), OTHER)).rejects.toThrow(HeadMovedError)
  })

  it('dry runs without posting', async () => {
    const io = fakeIo()
    const outcome = await postFinalReview(io, input('high'), SHA, { dryRun: true })
    expect(outcome).toMatchObject({ verdict: 'Approve', urls: [] })
    expect(outcome.reviews).toHaveLength(1)
    expect(io.postReview).not.toHaveBeenCalled()
  })

  it.each(['Bearer `', 'Authorization: Bearer `', 'Authorization: Bearer '])(
    'holds a credential following %s',
    async (prefix) => {
      const io = fakeIo()
      const summary = prefix + 'x'.repeat(18) + '`'
      await expect(postFinalReview(io, { ...input(), summary }, SHA)).rejects.toThrow(
        PossibleSecret,
      )
      expect(io.postReview).not.toHaveBeenCalled()
    },
  )

  it('checks inline text and pending answers before submitting the verdict', async () => {
    const io = fakeIo()
    const body = 'AKIA' + 'Z'.repeat(16)
    await expect(
      postFinalReview(io, { ...input(), summary: 'password: `' + 'x'.repeat(16) + '`' }, SHA),
    ).rejects.toThrow(PossibleSecret)
    const review = input('high')
    await expect(
      postFinalReview(
        io,
        { ...review, findings: review.findings.map((finding) => ({ ...finding, body })) },
        SHA,
      ),
    ).rejects.toThrow(PossibleSecret)
    await expect(
      postFinalReview(io, { ...review, answers: [{ thread: 'T1', body, at: 'a.ts' }] }, SHA),
    ).rejects.toThrow(PossibleSecret)
    expect(io.postReview).not.toHaveBeenCalled()
  })

  it('posts an approval', async () => {
    const io = fakeIo()
    const outcome = await postFinalReview(io, input('low'), SHA)
    expect(outcome).toMatchObject({
      verdict: 'Approve',
      urls: ['https://example.test/review/100'],
      reviewIds: [100],
      confirmed: true,
    })
  })

  it('submits nothing when this reviewer already posted this review', async () => {
    const io = fakeIo()
    const first = await postFinalReview(io, input('low'), SHA)
    expect(io.postReview.mock.calls[0]?.[0].body).toContain(
      '<!-- final-review-id review-id-0001 -->',
    )
    const again = await postFinalReview(io, input('low'), SHA)
    expect(io.postReview).toHaveBeenCalledOnce()
    expect(again).toMatchObject({
      alreadyPosted: true,
      confirmed: true,
      reviewIds: first.reviewIds,
      urls: first.urls,
    })
  })

  it("names no landed review when a recovery confirmed another draft's continuation", async () => {
    const io = fakeIo()
    const post = io.postReview.getMockImplementation() as ReviewIoPost
    io.postReview.mockImplementation(async (review) => {
      if (io.postReview.mock.calls.length === 1) return post(review)
      // Another post of the head lands its continuation; this one's own times out and never lands.
      await post({ ...review, body: review.body.replace('review-id-0001', 'review-id-0002') })
      throw new Error('HTTP 502: Bad Gateway')
    })
    const wide = { ...input('low'), findings: input('low').findings.concat(input('low').findings) }
    const outcome = await postFinalReview(io, wide, SHA, {
      limits: { maxComments: 1, maxBodyChars: 100_000 },
    })
    expect(outcome.confirmed).toBe(true)
    expect(outcome.reviewIds).toEqual([100, 101])
    expect(outcome.landedReviewId).toBeUndefined()
  })

  it('posts a new review of the same head, as a forced re-review makes', async () => {
    const io = fakeIo()
    await postFinalReview(io, input('low'), SHA)
    const again = await postFinalReview(io, { ...input('low'), reviewId: 'review-id-0002' }, SHA)
    expect(io.postReview).toHaveBeenCalledTimes(2)
    expect(again.alreadyPosted).toBeUndefined()
  })

  it('does not count a copy of the marker by another author, or on another head', async () => {
    const mark = `<!-- final-review-id review-id-0001 -->\n${reviewMarker(SHA, 'Approve', 'high')}`
    const forged = withSeed(asReviews([mark], 'mallory'))
    await postFinalReview(forged, input('low'), SHA)
    expect(forged.postReview).toHaveBeenCalledOnce()
    const older = withSeed(asReviews([mark.replaceAll(SHA, OTHER)]))
    await postFinalReview(older, input('low'), SHA)
    expect(older.postReview).toHaveBeenCalledOnce()
  })

  it('posts a review with no id, and says a repeat of it cannot be detected', async () => {
    const { reviewId: _id, ...bare } = input('low')
    const io = fakeIo()
    const first = await postFinalReview(io, bare, SHA)
    expect(first.warnings.join('\n')).toContain('no reviewId')
    await postFinalReview(io, bare, SHA)
    expect(io.postReview).toHaveBeenCalledTimes(2)
    const ids = io.postReview.mock.calls.map(
      ([review]) => /final-review-id (\S+) -->/u.exec(review.body)?.[1],
    )
    expect(ids[0]).toBeDefined()
    expect(ids[0]).not.toBe(ids[1])
  })

  it('warns that the already-posted check could not run, and posts', async () => {
    const unreadable = fakeIo({ listReviews: vi.fn(async () => Promise.reject(new Error('down'))) })
    const outcome = await postFinalReview(unreadable, input('low'), SHA)
    expect(unreadable.postReview).toHaveBeenCalledOnce()
    expect(outcome.warnings).toContain(
      'Could not check whether this review was already posted: reading the reviews failed; posting anyway.',
    )
    const anonymous = fakeIo({ trustedAuthors: vi.fn(async () => new Set<string>()) })
    const second = await postFinalReview(anonymous, input('low'), SHA)
    expect(second.warnings.join('\n')).toContain('the reviewer identity was unreadable')
  })

  it('still posts on a dry run', async () => {
    const io = fakeIo()
    await postFinalReview(io, input('low'), SHA)
    const dry = await postFinalReview(io, input('low'), SHA, { dryRun: true })
    expect(dry.alreadyPosted).toBeUndefined()
    expect(io.postReview).toHaveBeenCalledOnce()
  })
})

describe('postFinalReview event', () => {
  it('posts the verdict as its own event, on the first part only', async () => {
    const approve = fakeIo()
    await expect(postFinalReview(approve, input('low'), SHA)).resolves.toMatchObject({
      event: 'APPROVE',
    })
    expect(approve.postReview.mock.calls[0]?.[0].event).toBe('APPROVE')
    const changes = fakeIo()
    await postFinalReview(changes, input('blocking'), SHA)
    expect(changes.postReview.mock.calls[0]?.[0].event).toBe('REQUEST_CHANGES')
    const comment = fakeIo()
    const outcome = await postFinalReview(comment, withQuestion(), SHA)
    expect(outcome).toMatchObject({ event: 'COMMENT' })
    expect(outcome.downgraded).toBeUndefined()
    expect(comment.pullAuthor).not.toHaveBeenCalled()
    const many = fakeIo()
    const wide = { ...input('low'), findings: input('low').findings.concat(input('low').findings) }
    await postFinalReview(many, wide, SHA, {
      limits: { maxComments: 1, maxBodyChars: 100_000 },
    })
    expect(many.postReview.mock.calls.map(([review]) => review.event)).toEqual([
      'APPROVE',
      'COMMENT',
    ])
  })

  it("posts a COMMENT on the reviewer's own pull request, and says so", async () => {
    const io = fakeIo({ pullAuthor: vi.fn(async () => 'Bot[bot]') })
    const outcome = await postFinalReview(io, input('low'), SHA)
    expect(outcome).toMatchObject({
      verdict: 'Approve',
      event: 'COMMENT',
      downgraded: 'self-review',
    })
    expect(io.postReview.mock.calls[0]?.[0].event).toBe('COMMENT')
  })

  it('posts a COMMENT when the identity cannot be determined', async () => {
    const unknown = fakeIo({ trustedAuthors: vi.fn(async () => new Set<string>()) })
    await expect(postFinalReview(unknown, input('blocking'), SHA)).resolves.toMatchObject({
      event: 'COMMENT',
      downgraded: 'identity-unknown',
    })
    const noAuthor = fakeIo({ pullAuthor: vi.fn(async () => undefined) })
    await expect(postFinalReview(noAuthor, input('low'), SHA)).resolves.toMatchObject({
      downgraded: 'identity-unknown',
    })
    const failed = fakeIo({
      pullAuthor: vi.fn(async () => {
        throw new Error('network')
      }),
    })
    await expect(postFinalReview(failed, input('low'), SHA)).resolves.toMatchObject({
      downgraded: 'identity-unknown',
    })
  })

  it('waits for the author read after the identity read fails', async () => {
    let settled = false
    const io = fakeIo({
      trustedAuthors: vi.fn(async (): Promise<Set<string>> => {
        throw new Error('network')
      }),
      pullAuthor: vi.fn(async () => {
        await setImmediate()
        settled = true
        return 'dev'
      }),
    })
    const outcome = await postFinalReview(io, input('blocking'), SHA, { dryRun: true })
    expect(outcome).toMatchObject({ event: 'COMMENT', downgraded: 'identity-unknown' })
    expect(settled).toBe(true)
  })

  it('retries once as a COMMENT when GitHub rejects the event, and reports it', async () => {
    const io = fakeIo()
    const { postReview } = io
    postReview.mockRejectedValueOnce(new ReviewRejectedError('no', { cause: 'x' }))
    const outcome = await postFinalReview(io, input('blocking'), SHA)
    expect(outcome).toMatchObject({
      event: 'COMMENT',
      downgraded: 'rejected',
      urls: ['https://example.test/review/100'],
    })
    expect(postReview.mock.calls.map(([review]) => review.event)).toEqual([
      'REQUEST_CHANGES',
      'COMMENT',
    ])
  })

  it('does not retry other failures, or a rejected COMMENT', async () => {
    const broken = fakeIo({ postReview: vi.fn(async () => Promise.reject(new Error('boom'))) })
    await expect(postFinalReview(broken, input('low'), SHA)).rejects.toThrow('boom')
    expect(broken.postReview).toHaveBeenCalledOnce()
    const rejected = fakeIo({
      postReview: vi.fn(async () => Promise.reject(new ReviewRejectedError('no', { cause: 1 }))),
    })
    await expect(postFinalReview(rejected, withQuestion(), SHA)).rejects.toThrow(
      ReviewRejectedError,
    )
    expect(rejected.postReview).toHaveBeenCalledOnce()
  })

  it('reports the event on a dry run without posting', async () => {
    const io = fakeIo()
    await expect(postFinalReview(io, input('low'), SHA, { dryRun: true })).resolves.toMatchObject({
      event: 'APPROVE',
      urls: [],
    })
    expect(io.postReview).not.toHaveBeenCalled()
    expect(io.listReviews).not.toHaveBeenCalled()
  })

  it('reports the confirmed review ids, and warns instead of claiming a confirmation it lacks', async () => {
    const io = fakeIo()
    await expect(postFinalReview(io, input('low'), SHA)).resolves.toMatchObject({
      reviewIds: [100],
      confirmed: true,
      warnings: [],
    })
    const blind = fakeIo({ trustedAuthors: vi.fn(async () => new Set<string>()) })
    const outcome = await postFinalReview(blind, input('low'), SHA)
    expect(outcome).toMatchObject({ reviewIds: [], confirmed: false })
    expect(outcome.warnings).toEqual([
      expect.stringContaining('Could not check whether this review was already posted'),
      expect.stringContaining('could not be confirmed'),
      expect.stringContaining('was not dismissed'),
    ])
  })

  it('refuses a review that is not on the pull request', async () => {
    const io = fakeIo({ postReview: vi.fn(async () => 'https://example.test/phantom') })
    await expect(postFinalReview(io, input('low'), SHA)).rejects.toThrow(ReviewError)
  })

  it('posts nothing for a review with no parts', async () => {
    await expect(postReviews(fakeIo(), [])).resolves.toEqual({
      urls: [],
      event: 'COMMENT',
      confirmed: [],
      warnings: [],
    })
  })
})

describe('postFinalReview posted text', () => {
  const wordy = (body: string): ReviewInput => ({
    ...input('low'),
    findings: [{ pillar: 'rules', severity: 'low', title: 'T', body, path: 'a.ts', line: 1 }],
  })

  it('warns about long and narrating text without refusing', async () => {
    const io = fakeIo()
    const long = { ...wordy('The verifier confirmed it. ' + 'x'.repeat(900)), summary: '' }
    const outcome = await postFinalReview(io, long, SHA)
    expect(outcome.warnings).toEqual([
      expect.stringContaining('inline comment on a.ts:1 is'),
      expect.stringContaining('findings[0].body narrates the review'),
    ])
    expect(io.postReview).toHaveBeenCalledOnce()
  })

  it('posts text far over its target with a warning', async () => {
    const io = fakeIo()
    const outcome = await postFinalReview(io, wordy('x'.repeat(2500)), SHA)
    expect(outcome.warnings).toEqual([expect.stringContaining('over its 800 target')])
    expect(io.postReview).toHaveBeenCalledOnce()
  })

  it('applies custom targets on a dry run', async () => {
    const io = fakeIo()
    const custom = await postFinalReview(io, wordy('x'.repeat(50)), SHA, {
      dryRun: true,
      textLimits: { bodyTarget: 1200, inlineTarget: 10 },
    })
    expect(custom.warnings).toHaveLength(1)
  })
})

describe('reviewStatus', () => {
  const body = (sha: string, verdict: Verdict) => reviewMarker(sha, verdict, 'high')

  it('reports no review when none carries a marker', async () => {
    const io = fakeIo({ listReviews: vi.fn(async () => asReviews(['LGTM', 'plain'])) })
    await expect(reviewStatus(io)).resolves.toEqual({
      headSha: SHA,
      reviewedSha: null,
      verdict: null,
      effort: null,
      current: false,
      description: 'd'.repeat(64),
      descriptionChanged: false,
      skipped: false,
    })
  })

  it('reads the newest marker on the current head from a trusted author', async () => {
    const approved = fakeIo({
      listReviews: vi.fn(async () =>
        asReviews([body(OTHER, 'Request Changes'), `x\n${body(SHA, 'Approve')}`]),
      ),
    })
    await expect(reviewStatus(approved)).resolves.toMatchObject({
      reviewedSha: SHA,
      verdict: 'Approve',
      effort: 'high',
      current: true,
    })
    const stale = fakeIo({ listReviews: vi.fn(async () => asReviews([body(OTHER, 'Approve')])) })
    await expect(reviewStatus(stale)).resolves.toMatchObject({ current: false })
    const forged = fakeIo({
      listReviews: vi.fn(async () => [
        ...asReviews([body(OTHER, 'Request Changes')]),
        ...asReviews([body(SHA, 'Approve')], 'mallory'),
        ...asReviews([body(SHA, 'Approve')], null),
      ]),
    })
    await expect(reviewStatus(forged)).resolves.toMatchObject({
      reviewedSha: OTHER,
      current: false,
    })
  })

  it('approves only a current Approve whose check is completed with success', async () => {
    const at = async (verdict: Verdict, sha = SHA) =>
      reviewStatus(fakeIo({ listReviews: vi.fn(async () => asReviews([body(sha, verdict)])) }))
    const done = (conclusion: 'success' | 'neutral' | 'failure' | 'cancelled') =>
      ({ kind: 'completed', conclusion }) as const
    const approve = await at('Approve')
    expect(settle(approve, done('success'))).toEqual({
      check: 'success',
      approved: true,
      skipped: false,
    })
    // The check proves posting finished and was not superseded; anything less is not approval.
    for (const check of [
      { kind: 'in_progress' },
      { kind: 'none' },
      { kind: 'unreadable', reason: 'HTTP 502' },
      done('cancelled'),
      done('failure'),
    ] as const) {
      expect(settle(approve, check).approved).toBe(false)
    }
    expect(settle(approve, { kind: 'unreadable', reason: 'HTTP 502' }).check).toBe(
      'unreadable: HTTP 502',
    )
    // The verdict is the marker's: a success check never approves a Comment or a stale head.
    expect(settle(await at('Comment'), done('success')).approved).toBe(false)
    expect(settle(await at('Request Changes'), done('success')).approved).toBe(false)
    expect(settle(await at('Approve', OTHER), done('success')).approved).toBe(false)
  })

  it('treats a skip notice on the current head as skipped, never approved', async () => {
    const notice = `**Code review skipped:** lockfile\n\n${reviewMarker(SHA, 'Skipped', 'low')}`
    const skipped = fakeIo({
      listReviews: vi.fn(async () => asReviews([body(SHA, 'Approve'), notice])),
    })
    const status = await reviewStatus(skipped)
    expect(status).toMatchObject({
      verdict: 'Skipped',
      effort: 'low',
      current: true,
      skipped: true,
    })
    expect(settle(status, { kind: 'completed', conclusion: 'skipped' })).toMatchObject({
      approved: false,
      skipped: true,
    })
    expect(settle(status, { kind: 'completed', conclusion: 'success' }).skipped).toBe(true)
    expect(settle(status, { kind: 'in_progress' }).skipped).toBe(false)
    const stale = fakeIo({
      listReviews: vi.fn(async () => asReviews([reviewMarker(OTHER, 'Skipped', 'low')])),
    })
    await expect(reviewStatus(stale)).resolves.toMatchObject({ skipped: false })
    const forged = fakeIo({
      listReviews: vi.fn(async () => asReviews([notice], 'mallory')),
    })
    await expect(reviewStatus(forged)).resolves.toMatchObject({ skipped: false })
    const superseded = fakeIo({
      listReviews: vi.fn(async () => asReviews([notice, body(SHA, 'Request Changes')])),
    })
    await expect(reviewStatus(superseded)).resolves.toMatchObject({ skipped: false })
  })
})

it('passes changed and unchanged head paths through to the final writer', async () => {
  const io = fakeIo()
  const filename = 'src/Widgets/PaymentFlow/QuickExport-V2/BuildSummary.ts'
  const other = 'lib/Widgets/PaymentFlow/QuickExport-V2/BuildSummary.ts'
  io.listFiles.mockResolvedValue([{ filename }])
  const summary = `See \`${filename}:12\` and \`${other}#L42\``
  const result = await postFinalReview(io, { ...input(), summary }, SHA, {
    paths: new Set([other]),
  })
  expect(result.confirmed).toBe(true)
  expect(io.postReview.mock.calls[0]?.[1]).toEqual(new Set([filename, other]))
})
