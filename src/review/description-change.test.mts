import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildFollowUpContext } from './context.mts'
import type { FollowUpContext } from './context.mts'
import { parseReviewInput } from './finding.mts'
import {
  DESCRIPTION_MARKER_RE,
  MARKER_RE,
  descriptionChangedSince,
  descriptionHash,
  descriptionMarker,
} from './markers.mts'
import { planReview } from './plan.mts'
import { prepareReview } from './prepare.mts'
import { HEAD, conversation, fakeIo } from './prepare-fake-io.mts'
import { renderHeader, reviewMarker } from './render.mts'
import { reviewStatus } from './status.mts'
import { fakeIo as postIo } from './post-fake-io.mts'

const NOW = descriptionHash('T', 'new words')
const THEN = descriptionHash('T', 'old words')

describe('descriptionHash', () => {
  it('hashes the title and the description, ignoring line endings and outer whitespace', () => {
    expect(descriptionHash('T', 'a\r\nb\n')).toBe(descriptionHash(' T ', 'a\nb'))
    expect(descriptionHash('T', 'a')).not.toBe(descriptionHash('U', 'a'))
    expect(descriptionHash('T', 'a')).not.toBe(descriptionHash('T', 'b'))
    expect(descriptionHash('T', 'a')).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('says the description changed only for a review that recorded a different hash', () => {
    const body = `${reviewMarker(HEAD, 'Comment', 'high')}\n${descriptionMarker(THEN)}`
    expect(descriptionChangedSince(body, NOW)).toBe(true)
    expect(descriptionChangedSince(body, THEN)).toBe(false)
    expect(descriptionChangedSince(reviewMarker(HEAD, 'Comment', 'high'), NOW)).toBe(false)
    expect(descriptionChangedSince(undefined, NOW)).toBe(false)
  })

  it('leaves the verdict marker readable by every reader of MARKER_RE', () => {
    const body = renderHeader(
      {
        effort: 'high',
        summary: '',
        skipped: [],
        findings: [],
        questions: [],
        descriptionHash: THEN,
      },
      HEAD,
    )
    expect(MARKER_RE.exec(body)?.[1]).toBe(HEAD)
    expect(DESCRIPTION_MARKER_RE.exec(body)?.[1]).toBe(THEN)
    const without = renderHeader(
      { effort: 'high', summary: '', skipped: [], findings: [], questions: [] },
      HEAD,
    )
    expect(without).not.toContain('final-review-description')
  })
})

describe('parseReviewInput descriptionHash', () => {
  const base = { effort: 'high', summary: '', skipped: [], findings: [], questions: [] }

  it('keeps a valid hash and rejects anything else', () => {
    expect(parseReviewInput({ ...base, descriptionHash: THEN }).descriptionHash).toBe(THEN)
    expect(parseReviewInput(base)).not.toHaveProperty('descriptionHash')
    expect(() => parseReviewInput({ ...base, descriptionHash: 'zz --> <!--' })).toThrow(
      'descriptionHash must be 64 lowercase hex digits.',
    )
    expect(() => parseReviewInput({ ...base, descriptionHash: 7 })).toThrow(
      'descriptionHash must be 64 lowercase hex digits.',
    )
  })
})

describe('reviewStatus descriptionChanged', () => {
  const reviewed = (extra: string) => [
    {
      id: 1,
      url: 'u',
      body: `${reviewMarker(postIoHead(), 'Approve', 'high')}${extra}`,
      author: 'bot',
    },
  ]
  const postIoHead = () => 'c'.repeat(40)

  it('is set for a reviewed head whose recorded hash differs from the description now', async () => {
    const changed = postIo({
      listReviews: vi.fn(async () => reviewed(`\n${descriptionMarker(THEN)}`)),
      descriptionHash: vi.fn(async () => NOW),
    })
    await expect(reviewStatus(changed)).resolves.toMatchObject({
      current: true,
      descriptionChanged: true,
    })
    const same = postIo({
      listReviews: vi.fn(async () => reviewed(`\n${descriptionMarker(NOW)}`)),
      descriptionHash: vi.fn(async () => NOW),
    })
    await expect(reviewStatus(same)).resolves.toMatchObject({ descriptionChanged: false })
  })

  it('counts a review with no recorded hash as unchanged, and a moved head as not current', async () => {
    const old = postIo({
      listReviews: vi.fn(async () => reviewed('')),
      descriptionHash: vi.fn(async () => NOW),
    })
    await expect(reviewStatus(old)).resolves.toMatchObject({
      current: true,
      descriptionChanged: false,
    })
    const moved = postIo({
      headSha: vi.fn(async () => 'd'.repeat(40)),
      listReviews: vi.fn(async () => reviewed(`\n${descriptionMarker(THEN)}`)),
      descriptionHash: vi.fn(async () => NOW),
    })
    await expect(reviewStatus(moved)).resolves.toMatchObject({
      current: false,
      descriptionChanged: false,
    })
  })
})

function pull(body: string, reviewBody: string) {
  const base = conversation(HEAD)
  return {
    ...base,
    body,
    reviews: {
      nodes: [
        {
          id: 'r1',
          author: { login: 'bot' },
          state: 'COMMENTED',
          body: reviewBody,
          submittedAt: null,
          commit: { oid: HEAD },
        },
      ],
    },
  }
}

describe('buildFollowUpContext description', () => {
  const marked = (hash: string) =>
    `${reviewMarker(HEAD, 'Comment', 'high')}\n${descriptionMarker(hash)}`

  it('carries the hash it read and flags a description that changed since the last review', () => {
    const trusted = new Set(['bot'])
    const changed = buildFollowUpContext(pull('new words', marked(THEN)), trusted)
    expect(changed).toMatchObject({ descriptionHash: NOW, descriptionChanged: true })
    const same = buildFollowUpContext(pull('new words', marked(NOW)), trusted)
    expect(same.descriptionHash).toBe(NOW)
    expect(same).not.toHaveProperty('descriptionChanged')
    const old = buildFollowUpContext(
      pull('new words', reviewMarker(HEAD, 'Comment', 'high')),
      trusted,
    )
    expect(old).not.toHaveProperty('descriptionChanged')
  })
})

function context(overrides: Partial<FollowUpContext> = {}): FollowUpContext {
  return {
    title: 'T',
    author: 'octocat',
    intent: { body: '', issues: [] },
    headSha: HEAD,
    baseSha: 'c'.repeat(40),
    lines: 1000,
    reviewedSha: HEAD,
    verdict: 'Comment',
    effort: 'high',
    commitsSince: [],
    unread: { threads: 0, ownReview: false },
    olderSkipped: false,
    unresolved: [],
    priorQuestions: [],
    others: [],
    othersDropped: 0,
    restatable: [],
    answerable: [],
    ...overrides,
  }
}

describe('planReview after a description change', () => {
  const since = { status: 'identical', paths: [], lines: 0 }
  const input = (overrides: Partial<FollowUpContext>, extra: object = {}) =>
    planReview({
      paths: ['src/a.ts'],
      reviewableLines: 1000,
      context: context(overrides),
      since,
      ...extra,
    })

  it('plans a light follow-up on the reviewed head, with the reason', () => {
    const plan = input({ descriptionChanged: true })
    expect(plan).toMatchObject({ mode: 'light', effort: 'low', sinceSha: HEAD, upToDate: true })
    expect(plan.reasons).toEqual([
      'The title or description changed since the last review and the code did not: light review to settle its open questions against the new description.',
    ])
    expect(plan.pillars.map((p) => p.pillar)).toEqual(['correctness'])
  })

  it('keeps the escalation of a same-head plan without a description change', () => {
    const plan = planReview({
      paths: ['src/a.ts'],
      reviewableLines: 1000,
      context: context(),
    })
    expect(plan).toMatchObject({ mode: 'full', effort: 'high', sinceSha: null })
  })

  it('lets a requested effort above low review in full', () => {
    expect(input({ descriptionChanged: true }, { requested: 'high' }).mode).toBe('full')
  })
})

describe('prepareReview after a description change', () => {
  let out: string
  beforeEach(() => {
    out = mkdtempSync(join(tmpdir(), 'prepare-description-'))
  })
  afterEach(() => rmSync(out, { recursive: true, force: true }))

  const reviewedUnder = (hash: string | undefined) => {
    const io = fakeIo({ reviewed: HEAD })
    const base = conversation(HEAD)
    const body = `${reviewMarker(HEAD, 'Comment', 'high')}${hash === undefined ? '' : `\n${descriptionMarker(hash)}`}`
    io.conversation.mockResolvedValue({
      ...base,
      body: 'new words',
      reviews: {
        nodes: [
          {
            id: 'r1',
            author: { login: 'bot' },
            state: 'COMMENTED',
            body,
            submittedAt: null,
            commit: { oid: HEAD },
          },
        ],
      },
    })
    return io
  }

  const BASE = 'c'.repeat(40)

  it('writes an empty since-diff and plans a light follow-up, recording the hash it read', async () => {
    const summary = await prepareReview(reviewedUnder(THEN), {
      out,
      reviewedBase: () => BASE,
    })
    expect(summary.descriptionHash).toBe(descriptionHash('T', 'new words'))
    expect(summary.plan).toMatchObject({ mode: 'light', sinceSha: HEAD })
    expect(summary.written).toContain('since/INDEX.md')
    expect(readFileSync(join(out, 'since.patch'), 'utf8')).toBe('')
  })

  it('plans a --force review as it always did, whatever the description', async () => {
    const summary = await prepareReview(reviewedUnder(THEN), {
      out,
      reviewedBase: () => BASE,
      force: true,
    })
    expect(summary.plan).toMatchObject({ mode: 'full', sinceSha: null })
  })

  it.each([
    ['the earlier base is not the base now', () => 'e'.repeat(40)],
    ['the earlier base is unknown', () => undefined],
    ['no earlier base lookup exists', undefined],
  ])('plans the normal review when %s, as after a retarget', async (_name, reviewedBase) => {
    const summary = await prepareReview(reviewedUnder(THEN), {
      out,
      ...(reviewedBase === undefined ? {} : { reviewedBase }),
    })
    expect(summary.plan).toMatchObject({ mode: 'full', sinceSha: null })
    expect(summary.written).not.toContain('since/INDEX.md')
  })

  it('writes no since-diff when the description is the one the review read', async () => {
    const summary = await prepareReview(reviewedUnder(descriptionHash('T', 'new words')), { out })
    expect(summary.written).not.toContain('since/INDEX.md')
    expect(summary.plan.sinceSha).toBeNull()
    const old = await prepareReview(reviewedUnder(undefined), { out })
    expect(old.plan.sinceSha).toBeNull()
  })
})
