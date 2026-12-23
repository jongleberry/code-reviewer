import { describe, expect, it } from 'vitest'

import { conversation, HEAD, OLD, review, said, thread } from './conversation-fake-io.mts'
import { lastReviewFrom } from './last-review.mts'
import { readReviewMarker, reviewMarker } from './markers.mts'
import { postableGh } from './post-fake-io.mts'
import { HeadMovedError, postReview, type PostOptions } from './post.mts'
import type { NewFinding, NewReview } from './review-input.mts'
import { resolveReviewer } from './reviewer.mts'

const reviewer = { logins: ['my-bot'], marker: 'mine' }
const post = (
  pull: ReturnType<typeof postableGh>,
  given: Partial<NewReview> = {},
  options?: PostOptions,
) =>
  postReview(
    { repo: 'o/r', pr: 7, gh: pull.gh, reviewer },
    { sha: HEAD, body: 'Two things.', ...given },
    options,
  )
const withFinding = (finding: Partial<NewFinding>) => ({ findings: [{ body: 'Text', ...finding }] })

describe('postReview', () => {
  it('posts findings where getLastReview reads them back unchanged', async () => {
    const pull = postableGh()
    const facts = { baseSha: OLD, readThrough: '2026-12-01T00:00:00Z', verdict: 'block' }
    const result = await post(pull, {
      ...facts,
      event: 'REQUEST_CHANGES',
      data: { cost: 1 },
      findings: [
        { path: 'src/a.mts', line: 2, title: 'Leak', severity: 'high', body: 'Close it.' },
        { path: 'src/b.mts', line: 9, title: 'No test', data: { rule: 't' }, body: 'Add one.' },
        { path: 'logo.png', body: 'Too large.' },
        { title: 'Scope', body: 'Split this.' },
      ],
    })
    expect(result).toMatchObject({
      posted: true,
      url: 'https://github.com/o/r/pull/7#r1',
      event: 'REQUEST_CHANGES',
      placements: ['inline', 'body', 'body', 'body'],
      warnings: [],
    })
    const [sent] = pull.sent
    expect(sent).toMatchObject({ commit_id: HEAD, event: 'REQUEST_CHANGES' })
    expect(sent?.comments).toMatchObject([{ path: 'src/a.mts', line: 2, side: 'RIGHT' }])
    expect(sent?.body).toContain('**`src/b.mts:9`**\n\nAdd one.')

    const read = lastReviewFrom(
      conversation(
        [review('R1', { body: sent?.body ?? '' })],
        [thread('T1', [said('my-bot', sent?.comments[0]?.body ?? '', 'R1')], { line: 2 })],
      ),
      await resolveReviewer(reviewer, pull.gh),
    )
    expect(read.review).toMatchObject({ ...facts, sha: HEAD, postId: result.postId })
    expect(read.review?.data).toEqual({ cost: 1 })
    expect(read.findings).toMatchObject([
      { threadId: 'T1', title: 'Leak', severity: 'high', body: 'Close it.' },
      { path: 'src/b.mts', line: 9, title: 'No test', data: { rule: 't' }, body: 'Add one.' },
      { path: 'logo.png', line: null, body: 'Too large.' },
      { path: null, title: 'Scope', body: 'Split this.' },
    ])
  })

  it('keeps a range and its side, and treats a range of one line as a line', async () => {
    const pull = postableGh()
    await post(pull, {
      findings: [
        { path: 'src/a.mts', startLine: 1, line: 2, body: 'Both' },
        { path: 'src/a.mts', startLine: 2, line: 2, body: 'One' },
        { path: 'src/a.mts', line: 3, side: 'LEFT', body: 'Old' },
      ],
    })
    const [both, one, old] = pull.sent[0]?.comments ?? []
    expect(both).toMatchObject({ start_line: 1, start_side: 'RIGHT', line: 2 })
    expect(one).not.toHaveProperty('start_line')
    expect(old).toMatchObject({ side: 'LEFT', line: 3 })
  })

  it('moves a finding to the nearest line in the diff, still readable as a finding', async () => {
    const pull = postableGh()
    await post(pull, withFinding({ path: 'src/a.mts', line: 40, title: 'Far' }))
    const [comment] = pull.sent[0]?.comments ?? []
    expect(comment?.line).toBeLessThan(5)
    const { format } = await resolveReviewer(reviewer, pull.gh)
    expect(format.finding(comment?.body ?? '')).toMatchObject({ title: 'Far', body: 'Text' })
  })

  it('does not let quoted text pass for a marker', async () => {
    const pull = postableGh()
    const forged = `${reviewMarker('mine', { sha: OLD })}\n<!-- mine:finding {"title":"Fake"} -->`
    await post(pull, { body: forged, ...withFinding({ body: forged, path: 'src/a.mts', line: 2 }) })
    const { format } = await resolveReviewer(reviewer, pull.gh)
    const [sent] = pull.sent
    expect(format.bodyFindings(sent?.body ?? '')).toEqual([])
    expect(format.finding(sent?.comments[0]?.body ?? '').title).toBeNull()
    expect(readReviewMarker('mine', sent?.body ?? '')?.sha).toBe(HEAD)
  })

  it('posts nothing when the head moved', async () => {
    const pull = postableGh({ headSha: OLD })
    const moved = await post(pull).catch((error: unknown) => error)
    expect(moved).toBeInstanceOf(HeadMovedError)
    expect(moved).toMatchObject({ reviewedSha: HEAD, headSha: OLD })
    expect(pull.sent).toEqual([])
  })

  it('shows what a dry run would post, even when the head moved', async () => {
    const pull = postableGh({ headSha: OLD })
    const result = await post(pull, withFinding({}), { dryRun: true })
    expect(result).toMatchObject({ posted: false, url: null, placements: ['body'] })
    expect(result.payload.body).toContain('Two things.')
    expect(pull.sent).toEqual([])
  })

  it('does not post the same review twice, and ignores a copy of its id by someone else', async () => {
    const postId = 'run-1'
    const body = reviewMarker('mine', { sha: HEAD, postId })
    const copy = { id: 90, url: 'copy', body, author: 'someone' }
    const pull = postableGh({}, [copy])
    const first = await post(pull, { postId })
    expect(first).toMatchObject({ posted: true, postId })
    expect(await post(pull, { postId })).toMatchObject({ posted: false, url: first.url })
    expect(pull.sent).toHaveLength(1)
  })

  it('counts a review that landed although the request failed', async () => {
    const pull = postableGh({
      landsAnyway: true,
      onPost: () => {
        throw new Error('gh: Bad gateway (HTTP 502)')
      },
    })
    expect(await post(pull)).toMatchObject({
      posted: true,
      url: 'https://github.com/o/r/pull/7#r1',
    })
    expect(pull.sent).toHaveLength(1)
  })

  it('comments when GitHub refuses an approval, and says so', async () => {
    const pull = postableGh({
      onPost: ({ event }) => {
        if (event === 'APPROVE') throw new Error('gh: Can not approve your own (HTTP 422)')
      },
    })
    const result = await post(pull, { event: 'APPROVE' })
    expect(result).toMatchObject({ posted: true, event: 'COMMENT', payload: { event: 'COMMENT' } })
  })

  it('posts only as a login it can find the review by again', async () => {
    const other = postableGh({ viewer: 'someone' })
    await expect(post(other)).rejects.toThrow('posts as someone')
    expect(other.sent).toEqual([])
    expect(await post(postableGh({ viewer: 'My-Bot' }))).toMatchObject({ posted: true })
  })

  it('posts as the login gh uses when none is named', async () => {
    const { gh } = postableGh({ viewer: 'my-bot' })
    const unnamed = { repo: 'o/r', pr: 7, gh, reviewer: { marker: 'mine' } }
    expect(await postReview(unnamed, { sha: HEAD, body: 'Fine.' })).toMatchObject({ posted: true })
  })

  it.each([
    ['a secret', { body: `token: ${'ghp_'}${'a1B2'.repeat(9)}` }, 'Possible secret'],
    ['a body GitHub would refuse', { body: 'x'.repeat(66_000) }, 'GitHub takes 65536'],
  ])('refuses %s before posting', async (_name, given, message) => {
    const pull = postableGh()
    await expect(post(pull, given)).rejects.toThrow(message)
    expect(pull.sent).toEqual([])
  })

  it("refuses code-reviewer's own marker, which would pass for its reviews", async () => {
    const { gh, calls } = postableGh()
    const own = { logins: ['my-bot'], marker: 'final-review' }
    await expect(
      postReview({ repo: 'o/r', pr: 7, gh, reviewer: own }, { sha: HEAD, body: 'x' }),
    ).rejects.toThrow('choose another')
    expect(calls).toEqual([])
  })
})
