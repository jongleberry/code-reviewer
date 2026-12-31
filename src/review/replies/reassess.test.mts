import { describe, expect, it } from 'vitest'

import type { Judgment } from './judge.mts'
import { parseReplyMarker, replyMarker } from './marker.mts'
import { reassess, replyReviewInput, summaryLine } from './reassess.mts'
import type { StandingFinding } from './candidates.mts'
import type { ReplyPlan } from './select.mts'

const standing = (
  thread: string | null,
  severity: StandingFinding['severity'],
  title = `Finding ${thread}`,
): StandingFinding => ({ thread, severity, pillar: 'congruence', title, path: 'a.ts', line: 1 })

const plan = (overrides: Partial<ReplyPlan> = {}): ReplyPlan => ({
  headSha: 'a'.repeat(40),
  reviewedSha: 'a'.repeat(40),
  reviewId: 'R1',
  author: 'dev',
  effort: 'high',
  posted: 'Request Changes',
  questions: [],
  questionThreads: [],
  standing: [standing('T1', 'blocking')],
  candidates: [],
  unjudged: [],
  dropped: [],
  resolvedThreads: new Set(),
  unreadThreads: 0,
  uncheckedBlockers: 0,
  ...overrides,
})

const judged = (
  thread: string,
  outcome: Judgment['outcome'],
  severity: Judgment['severity'] = 'blocking',
): Judgment => ({ thread, outcome, severity, why: 'Because.' })

describe('the id of a verdict-only review', () => {
  const answering = (thread: string) =>
    plan({
      questionThreads: [
        {
          thread,
          question: { question: `Question ${thread}?`, askOf: 'author', why: 'It decides.' },
          answered: true,
        },
      ],
    })
  const idOf = (base: ReplyPlan) => replyReviewInput(base, reassess(base, []), []).reviewId

  it('differs for two answered questions of one head, and repeats for one', () => {
    expect(idOf(answering('Q1'))).toBe(idOf(answering('Q1')))
    expect(idOf(answering('Q1'))).not.toBe(idOf(answering('Q2')))
    expect(idOf(answering('Q1'))).not.toBe(idOf(plan()))
  })
})

describe('reply markers', () => {
  it('keeps the description hash of the review it answers, so a later edit still counts', () => {
    const hash = 'b'.repeat(64)
    const base = plan({ descriptionHash: hash })
    expect(replyReviewInput(base, reassess(base, []), []).descriptionHash).toBe(hash)
    expect(replyReviewInput(plan(), reassess(plan(), []), [])).not.toHaveProperty(
      'descriptionHash',
      hash,
    )
  })

  it('round-trips a state and a severity', () => {
    expect(parseReplyMarker(`text\n\n${replyMarker('downgraded', 'medium')}`)).toEqual({
      state: 'downgraded',
      severity: 'medium',
    })
    expect(parseReplyMarker(replyMarker('settled'))).toEqual({ state: 'settled' })
    expect(parseReplyMarker('no marker')).toBeUndefined()
  })
})

describe('reassess', () => {
  it('keeps the verdict when an older review thread was not read', () => {
    const unread = plan({ unreadThreads: 2 })
    const result = reassess(unread, [judged('T1', 'settled')])
    expect(result).toMatchObject({
      before: 'Request Changes',
      after: 'Request Changes',
      changes: false,
      refused: expect.stringContaining('2 review threads were not fully read'),
    })
    expect(result.remaining).toEqual([])
  })

  it('keeps Request Changes while a blocker someone else resolved may be unchecked', () => {
    const result = reassess(plan({ uncheckedBlockers: 1 }), [judged('T1', 'settled')])
    expect(result).toMatchObject({
      before: 'Request Changes',
      after: 'Approve',
      changes: false,
      refused: expect.stringContaining('1 blocking findings were resolved by someone else'),
    })
    // The blocker is not brought back as a finding.
    expect(result.remaining).toEqual([])
  })

  it('still lowers a Comment, which no blocker can be behind', () => {
    const comment = plan({
      posted: 'Comment',
      standing: [standing('T1', 'high')],
      uncheckedBlockers: 1,
    })
    expect(reassess(comment, [judged('T1', 'settled')])).toMatchObject({
      after: 'Approve',
      changes: true,
    })
  })

  it('never changes the verdict when the head moved', () => {
    const moved = plan({ headSha: 'c'.repeat(40) })
    const result = reassess(moved, [judged('T1', 'settled')])
    expect(result).toMatchObject({
      before: 'Request Changes',
      after: 'Request Changes',
      changes: false,
      keptForMovedHead: expect.stringContaining('follow-up review'),
    })
    expect(result.remaining).toEqual([])
    expect(reassess(moved, [judged('T1', 'settled')]).changes).toBe(false)
  })

  it('still refuses for unread threads when the head moved too', () => {
    const both = plan({ headSha: 'c'.repeat(40), unreadThreads: 2 })
    expect(reassess(both, [judged('T1', 'settled')])).toMatchObject({
      changes: false,
      keptForMovedHead: expect.stringContaining('follow-up review'),
      refused: expect.stringContaining('2 review threads were not fully read'),
    })
  })

  it('settling the only blocking finding lowers Request Changes to Approve', () => {
    const result = reassess(plan(), [judged('T1', 'settled')])
    expect(result).toMatchObject({
      before: 'Request Changes',
      after: 'Approve',
      changes: true,
    })
    expect(result.remaining).toEqual([])
  })

  it('approves a legacy Comment when the author settles its high finding on the same head', () => {
    const old = plan({ posted: 'Comment', standing: [standing('T1', 'high')] })
    expect(reassess(old, [judged('T1', 'settled')])).toMatchObject({
      before: 'Comment',
      after: 'Approve',
      changes: true,
      remaining: [],
    })
  })

  it('approves a legacy Comment when the high finding stays open', () => {
    const old = plan({ posted: 'Comment', standing: [standing('T1', 'high')] })
    const judgments = [judged('T1', 'open', 'high')]
    const result = reassess(old, judgments)
    expect(result).toMatchObject({
      before: 'Comment',
      after: 'Approve',
      changes: true,
      remaining: [standing('T1', 'high')],
    })
    expect(replyReviewInput(old, result, judgments).summary).toContain('current verdict policy')
  })

  it('approves a legacy Comment when the high finding drops to medium', () => {
    const old = plan({ posted: 'Comment', standing: [standing('T1', 'high')] })
    expect(reassess(old, [judged('T1', 'downgraded', 'medium')])).toMatchObject({
      before: 'Comment',
      after: 'Approve',
      changes: true,
      remaining: [standing('T1', 'medium')],
    })
  })

  it('approves a legacy Comment when the reply settles only an unrelated finding', () => {
    const old = plan({
      posted: 'Comment',
      standing: [standing('T1', 'high'), standing('T2', 'low')],
    })
    expect(reassess(old, [judged('T2', 'settled')])).toMatchObject({
      changes: true,
      after: 'Approve',
      remaining: [standing('T1', 'high')],
    })
  })

  it('keeps a legacy Comment when a product question could also explain it', () => {
    const old = plan({
      posted: 'Comment',
      standing: [standing('T1', 'high')],
      questions: [{ question: 'When?', askOf: 'product', why: 'Rollout timing' }],
    })
    expect(reassess(old, [judged('T1', 'settled')]).refused).toContain('full review')
  })

  it('refuses to turn a Comment into an Approve when nothing in the findings explains the Comment', () => {
    const comment = plan({ posted: 'Comment', standing: [standing('T1', 'medium')] })
    expect(reassess(comment, [])).toMatchObject({
      before: 'Approve',
      after: 'Approve',
      changes: false,
      refused: expect.stringContaining('full review'),
    })
  })

  it('a blocking finding lowered to medium or high gives Approve', () => {
    expect(reassess(plan(), [judged('T1', 'downgraded', 'medium')])).toMatchObject({
      after: 'Approve',
      changes: true,
    })
    expect(reassess(plan(), [judged('T1', 'downgraded', 'high')])).toMatchObject({
      after: 'Approve',
      changes: true,
    })
  })

  it('an open reply changes nothing', () => {
    expect(reassess(plan(), [judged('T1', 'open')])).toMatchObject({
      after: 'Request Changes',
      changes: false,
    })
  })

  it('another blocking finding keeps Request Changes', () => {
    const two = plan({ standing: [standing('T1', 'blocking'), standing('T2', 'blocking')] })
    expect(reassess(two, [judged('T1', 'settled')])).toMatchObject({
      after: 'Request Changes',
      changes: false,
    })
  })

  it('open questions keep an approve at Comment', () => {
    const question = { question: 'q?', askOf: 'author', why: 'w' } as const
    expect(reassess(plan({ questions: [question] }), [judged('T1', 'settled')])).toMatchObject({
      after: 'Comment',
      changes: true,
    })
  })

  it('never raises a verdict', () => {
    const approved = plan({ posted: 'Approve', standing: [standing('T1', 'blocking')] })
    const result = reassess(approved, [judged('T1', 'open')])
    expect(result.changes).toBe(false)
    expect(result.refused).toBeUndefined()
  })

  it('refuses a change when the posted verdict was not derived from these findings', () => {
    const odd = plan({ posted: 'Request Changes', standing: [standing('T1', 'high')] })
    const result = reassess(odd, [judged('T1', 'settled')])
    expect(result.changes).toBe(false)
    expect(result.refused).toContain('full review')
  })

  it('a finding with no path or line still counts', () => {
    const bare = plan({ standing: [{ ...standing('T1', 'blocking'), path: null, line: null }] })
    expect(reassess(bare, [judged('T1', 'open')]).after).toBe('Request Changes')
  })

  it('a body finding without a thread stays standing', () => {
    const body = plan({ standing: [standing(null, 'blocking')] })
    expect(reassess(body, []).remaining).toHaveLength(1)
  })
})

describe('the review for the same head', () => {
  it('lists the replies that moved it and keeps remaining findings, standing only when threaded', () => {
    const base = plan({
      standing: [
        standing('T1', 'blocking', 'One'),
        standing('T2', 'high', 'Two'),
        standing(null, 'low', 'Body'),
      ],
      posted: 'Request Changes',
    })
    const judgments = [
      judged('T1', 'settled'),
      judged('T2', 'downgraded', 'medium'),
      judged('T3', 'open'),
    ]
    const result = reassess(base, judgments)
    const input = replyReviewInput(base, result, judgments)
    expect(input.summary).toBe(
      'Re-assessed after the author\'s replies: settled "One"; lowered "Two" to medium.',
    )
    expect(
      input.findings.map((finding) => [
        finding.title,
        finding.severity,
        (finding as { standing?: true }).standing,
      ]),
    ).toEqual([
      ['Two', 'medium', true],
      ['Body', 'low', undefined],
    ])
    expect(input.effort).toBe('high')
  })

  it('falls back to the default effort and names a finding it cannot find', () => {
    const base = plan({ effort: 'bogus', posted: 'Request Changes' })
    const judgments = [judged('GONE', 'settled')]
    expect(summaryLine(judgments, base)).toContain('"a finding"')
    expect(replyReviewInput(base, reassess(base, judgments), judgments).effort).toBeDefined()
  })
})

describe('the review id', () => {
  it('is the same for the same judgments and differs when they differ', () => {
    const base = plan()
    const settled = [judged('T1', 'settled')]
    const first = replyReviewInput(base, reassess(base, settled), settled)
    const again = replyReviewInput(base, reassess(base, settled), settled)
    const lowered = [judged('T1', 'downgraded', 'medium')]
    const other = replyReviewInput(base, reassess(base, lowered), lowered)
    expect(first.reviewId).toBe(again.reviewId)
    expect(first.reviewId).not.toBe(other.reviewId)
    expect(first.reviewId).toMatch(/^[A-Za-z0-9_-]{8,64}$/u)
  })
})

describe('author questions', () => {
  const asked = { question: 'Should retries cap?', askOf: 'author' as const, why: 'It loops.' }
  const other = { question: 'Is v1 gone?', askOf: 'author' as const, why: 'Rollout.' }
  const asking = (overrides: Partial<ReplyPlan> = {}) =>
    plan({
      posted: 'Comment',
      standing: [standing('T1', 'medium')],
      questions: [asked],
      questionThreads: [{ thread: 'Q1', question: asked, answered: false }],
      ...overrides,
    })
  const answer = (thread: string, outcome: Judgment['outcome']): Judgment => ({
    thread,
    outcome,
    severity: 'low',
    why: 'Because.',
    question: true,
  })

  it('turns Comment into Approve on the same head when the only open question is answered', () => {
    const judgments = [answer('Q1', 'settled')]
    const result = reassess(asking(), judgments)
    expect(result).toMatchObject({ before: 'Comment', after: 'Approve', changes: true })
    expect(result.openQuestions).toEqual([])
    expect(result.remaining).toEqual([standing('T1', 'medium')])
    const input = replyReviewInput(asking(), result, judgments)
    expect(input.questions).toEqual([])
    expect(input.summary).toBe(
      'Re-assessed after the author\'s replies: answered "Should retries cap?".',
    )
  })

  it('keeps Comment while the question stays open', () => {
    const result = reassess(asking(), [answer('Q1', 'open')])
    expect(result).toMatchObject({ before: 'Comment', after: 'Comment', changes: false })
    expect(result.refused).toBeUndefined()
    expect(result.openQuestions).toEqual([asked])
  })

  it('keeps Comment while another question stays open, and writes it again without a new thread', () => {
    const two = asking({
      questions: [asked, other],
      questionThreads: [{ thread: 'Q1', question: asked, answered: false }],
    })
    const judgments = [answer('Q1', 'settled'), judged('T1', 'settled', 'medium')]
    const result = reassess(two, judgments)
    expect(result).toMatchObject({ after: 'Comment', changes: false })
    expect(replyReviewInput(two, result, judgments).questions).toEqual([
      { ...other, standing: true },
    ])
  })

  it('counts a question judged answered by an earlier run as answered', () => {
    const two = asking({
      questions: [asked, other],
      questionThreads: [
        { thread: 'Q1', question: asked, answered: true },
        { thread: 'Q2', question: other, answered: false },
      ],
    })
    expect(reassess(two, [answer('Q2', 'open')]).openQuestions).toEqual([other])
    expect(reassess(two, [answer('Q2', 'settled')])).toMatchObject({
      after: 'Approve',
      changes: true,
    })
  })

  it('never changes the verdict when the head moved, whatever the answer', () => {
    const moved = asking({ headSha: 'c'.repeat(40) })
    expect(reassess(moved, [answer('Q1', 'settled')])).toMatchObject({
      before: 'Comment',
      after: 'Comment',
      changes: false,
      keptForMovedHead: expect.stringContaining('follow-up review'),
    })
  })

  it('names an answered question in the summary and leaves an open one out', () => {
    const long = { ...asked, question: 'x'.repeat(80) }
    const plain = asking({ questionThreads: [{ thread: 'Q1', question: long, answered: false }] })
    expect(summaryLine([answer('Q1', 'settled')], plain)).toContain(`"${'x'.repeat(60)}..."`)
    expect(summaryLine([answer('Q1', 'open')], plain)).toContain('current verdict policy')
  })
})
