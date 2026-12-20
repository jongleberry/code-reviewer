import { describe, expect, it } from 'vitest'

import type { PrConversation, ReviewThread } from './context-query.mts'
import { idMarker } from './markers.mts'
import { renderQuestionComment, type Question } from './question.mts'
import { staleQuestionThreads } from './stale-questions.mts'

const BOT = 'bot[bot]'
const TRUSTED = new Set([BOT])
const asked: Question = { question: 'Cap retries?', askOf: 'author', why: 'It loops.' }
const other: Question = { question: 'Is v1 gone?', askOf: 'author', why: 'Rollout.' }

const thread = (
  id: string,
  review: string,
  question: Question,
  options: { login?: string; resolved?: boolean } = {},
): ReviewThread =>
  ({
    id,
    isResolved: options.resolved === true,
    comments: {
      nodes: [
        {
          author: { login: options.login ?? BOT },
          body: renderQuestionComment(question),
          pullRequestReview: { id: review },
        },
      ],
    },
  }) as unknown as ReviewThread

const pull = (...threads: ReviewThread[]): PrConversation =>
  ({
    reviews: {
      nodes: [
        { id: 'R1', body: idMarker('first-review') },
        { id: 'R2', body: idMarker('second-review') },
      ],
    },
    reviewThreads: { nodes: threads },
  }) as unknown as PrConversation

describe('staleQuestionThreads', () => {
  it('lists an earlier thread for a question the new review asks again or dropped', () => {
    const conversation = pull(
      thread('T1', 'R1', asked),
      thread('T2', 'R1', other),
      thread('T3', 'R2', asked),
    )
    expect(staleQuestionThreads(conversation, TRUSTED, [asked], 'second-review')).toEqual([
      'T1',
      'T2',
    ])
  })

  it('keeps the thread of a question the review only carries forward', () => {
    const conversation = pull(thread('T1', 'R1', asked), thread('T2', 'R1', other))
    expect(
      staleQuestionThreads(conversation, TRUSTED, [{ ...asked, standing: true }], 'second-review'),
    ).toEqual(['T2'])
  })

  it('leaves a resolved thread, a look-alike by someone else, and a finding thread alone', () => {
    const finding = {
      id: 'T4',
      isResolved: false,
      comments: { nodes: [{ author: { login: BOT }, body: '**[low · rules]** T\n\nb' }] },
    } as unknown as ReviewThread
    const empty = {
      id: 'T5',
      isResolved: false,
      comments: { nodes: [] },
    } as unknown as ReviewThread
    const ghost = thread('T6', 'R1', asked)
    ghost.comments.nodes[0]!.author = null
    const conversation = pull(
      ghost,
      thread('T1', 'R1', asked, { resolved: true }),
      thread('T2', 'R1', asked, { login: 'dev' }),
      finding,
      empty,
    )
    expect(staleQuestionThreads(conversation, TRUSTED, [], 'second-review')).toEqual([])
  })

  it('reads a thread with no review as an earlier one', () => {
    const bare = thread('T1', 'R1', asked)
    bare.comments.nodes[0]!.pullRequestReview = null
    expect(staleQuestionThreads(pull(bare), TRUSTED, [], 'second-review')).toEqual(['T1'])
  })
})
