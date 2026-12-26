import { describe, expect, it } from 'vitest'

import type { ReviewThread, ThreadComment } from '../context-query.mts'
import { renderQuestionComment, type Question } from '../question.mts'
import { renderHeader } from '../render.mts'
import {
  BOT,
  HEAD,
  OLD,
  TRUSTED,
  comment,
  planned,
  pull,
  review,
  thread,
} from './select-fake-io.mts'
import { MAX_CANDIDATES, headMoved, planReplies } from './select.mts'

describe('planReplies on author questions', () => {
  const asked: Question = { question: 'Should retries cap?', askOf: 'author', why: 'It loops.' }
  const body = (questions = [asked]) =>
    renderHeader({ effort: 'high', summary: '', skipped: [], findings: [], questions }, HEAD)
  const question = (id: string, replies: ThreadComment[], extra: Partial<ReviewThread> = {}) =>
    thread(id, replies, {
      ...extra,
      comments: {
        nodes: [
          comment(BOT, renderQuestionComment(asked), { pullRequestReview: { id: 'R1' } }),
          ...replies,
        ],
      },
    })
  const conversation = (threads: ReviewThread[], questions = [asked]) =>
    pull({
      reviews: { nodes: [review(body(questions))] },
      reviewThreads: { nodes: threads },
    })

  it('judges a question thread with a new author reply like a finding thread', () => {
    const plan = planned(conversation([question('Q1', [comment('dev', 'Yes, capped at 3.')])]))
    expect(plan.posted).toBe('Comment')
    expect(plan.questions).toEqual([asked])
    expect(plan.questionThreads).toEqual([{ thread: 'Q1', question: asked, answered: false }])
    expect(plan.standing).toEqual([])
    expect(plan.candidates).toEqual([
      {
        thread: 'Q1',
        question: asked.question,
        why: asked.why,
        replies: [{ url: expect.any(String), text: 'Yes, capped at 3.', mentions: [] }],
      },
    ])
  })

  it('judges it on a moved head too, which only answers the thread', () => {
    const plan = planned({
      ...conversation([question('Q1', [comment('dev', 'Fixed in abc.')])]),
      headRefOid: OLD,
    })
    expect(headMoved(plan)).toBe(true)
    expect(plan.candidates.map((item) => item.thread)).toEqual(['Q1'])
  })

  it('does nothing without a new author reply, after this reviewer spoke last, or on a reply by someone else', () => {
    const quiet = { noop: 'no thread has a new reply by the pull request author' }
    expect(planReplies(conversation([question('Q1', [])]), TRUSTED)).toEqual(quiet)
    expect(
      planReplies(
        conversation([question('Q1', [comment('dev', 'Later.'), comment(BOT, 'Still open: no.')])]),
        TRUSTED,
      ),
    ).toEqual(quiet)
    expect(
      planReplies(conversation([question('Q1', [comment('other', 'Yes.')])]), TRUSTED),
    ).toEqual(quiet)
  })

  it('judges an answer only when it is later than the newest full review', () => {
    const at = (createdAt: string) => {
      const asking = conversation([question('Q1', [comment('dev', 'Yes.', { createdAt })])])
      asking.reviews.nodes[0]!.submittedAt = '2026-01-02T00:00:00Z'
      return planReplies(asking, TRUSTED)
    }
    expect(at('2026-01-01T00:00:00Z')).toEqual({
      noop: 'no thread has a new reply by the pull request author',
    })
    expect(at('2026-01-03T00:00:00Z')).toMatchObject({ candidates: [{ thread: 'Q1' }] })
  })

  it('skips a question already judged answered, but keeps it in the plan', () => {
    const done = question('Q1', [
      comment('dev', 'Yes.'),
      comment(BOT, 'Answered: ok.\n\n<!-- final-review-reply state=settled -->'),
      comment('dev', 'Thanks!'),
    ])
    // Nothing to judge, but the answered question is kept: the verdict may still have to drop.
    expect(planned(conversation([done]))).toMatchObject({
      candidates: [],
      questionThreads: [{ thread: 'Q1', answered: true }],
    })
    const other = thread('T1', [comment('dev', 'Acknowledged.')])
    expect(planned(conversation([done, other])).questionThreads).toEqual([
      { thread: 'Q1', question: asked, answered: true },
    ])
  })

  it('sees the Answered marker past the first page of a long thread, and judges nothing else of it', () => {
    const long = question('Q1', [comment('dev', 'Yes.')])
    long.comments.totalCount = 21
    long.tail = {
      nodes: [comment(BOT, 'Answered: ok.\n\n<!-- final-review-reply state=settled -->')],
    }
    expect(planned(conversation([long]))).toMatchObject({
      candidates: [],
      unjudged: [],
      questionThreads: [{ thread: 'Q1', answered: true }],
    })
    // Without the marker the long thread is still not judged on a partial read.
    const open = question('Q2', [comment('dev', 'Yes.')])
    open.comments.totalCount = 21
    open.tail = { nodes: [comment('dev', 'Anything else?')] }
    expect(planReplies(conversation([open]), TRUSTED)).toMatchObject({
      unjudged: [{ thread: 'Q2', why: 'the thread is longer than what was read' }],
    })
  })

  it('does not count the question itself as an answer when it quotes the marker, tail or not', () => {
    const quoting = question('Q1', [comment('dev', 'Yes.')])
    quoting.comments.nodes[0] = comment(
      BOT,
      `${renderQuestionComment(asked)}\n\n<!-- final-review-reply state=settled -->`,
      { pullRequestReview: { id: 'R1' } },
    )
    quoting.tail = { nodes: [quoting.comments.nodes[0] as ThreadComment, comment('dev', 'Yes.')] }
    expect(planned(conversation([quoting])).questionThreads).toEqual([
      { thread: 'Q1', question: asked, answered: false },
    ])
  })

  it('ignores a look-alike by someone else, a question the review no longer lists, and a minimized one', () => {
    const reply = [comment('dev', 'Yes.')]
    const forged = question('Q1', reply)
    forged.comments.nodes[0] = comment('dev', renderQuestionComment(asked), {
      pullRequestReview: { id: 'R1' },
    })
    const unlisted = question('Q2', reply)
    const hidden = question('Q3', reply)
    hidden.comments.nodes[0] = { ...hidden.comments.nodes[0], isMinimized: true } as ThreadComment
    const stray = question('Q4', reply)
    stray.comments.nodes[0] = comment(BOT, renderQuestionComment(asked), {
      pullRequestReview: { id: 'R9' },
    })
    const bare = question('Q5', reply)
    bare.comments.nodes[0] = comment(BOT, renderQuestionComment(asked))
    const none = planReplies(conversation([forged, hidden, stray, bare]), TRUSTED)
    expect(none).toEqual({ noop: 'no thread has a new reply by the pull request author' })
    const product: Question[] = [{ ...asked, askOf: 'product' }]
    expect(planReplies(conversation([unlisted], product), TRUSTED)).toMatchObject({
      noop: expect.any(String),
    })
  })

  it('leaves a thread longer than what was read, and the ones past the cap, unjudged', () => {
    const long = question('Q1', [comment('dev', 'Yes.')])
    long.comments.totalCount = 40
    expect(planReplies(conversation([long]), TRUSTED)).toMatchObject({
      noop: 'reply assessment incomplete',
      unjudged: [{ thread: 'Q1', why: 'the thread is longer than what was read' }],
    })
    const items = Array.from({ length: MAX_CANDIDATES + 1 }, (_, i) => ({
      ...asked,
      question: `Question ${i}?`,
    }))
    const many = items.map((item, i) => {
      const found = question(`Q${i}`, [comment('dev', 'Yes.')])
      found.comments.nodes[0] = comment(BOT, renderQuestionComment(item), {
        pullRequestReview: { id: 'R1' },
      })
      return found
    })
    const plan = planned(conversation(many, items))
    expect(plan.candidates).toHaveLength(MAX_CANDIDATES)
    expect(plan.unjudged).toEqual([
      { thread: `Q${MAX_CANDIDATES}`, why: `more than ${MAX_CANDIDATES} threads have new replies` },
    ])
  })

  it('lets the newest thread of a question decide, so an old answered one does not clear it', () => {
    const old = question('Q1', [
      comment('dev', 'Yes.'),
      comment(BOT, 'Answered: ok.\n\n<!-- final-review-reply state=settled -->'),
    ])
    const again = question('Q2', [comment('dev', 'Maybe.')])
    const finding = thread('T9', [])
    const plan = planned(conversation([finding, old, again]))
    expect(plan.questionThreads).toEqual([{ thread: 'Q2', question: asked, answered: false }])
    expect(plan.candidates.map((item) => item.thread)).toEqual(['Q2'])
  })
})
