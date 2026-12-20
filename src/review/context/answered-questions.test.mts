import { describe, expect, it } from 'vitest'

import type { PrConversation, ReviewThread, ThreadComment } from '../context-query.mts'
import { renderQuestionComment } from '../question.mts'
import { replyMarker } from '../replies/marker.mts'
import { answeredQuestions } from './answered-questions.mts'

const TRUSTED = new Set(['bot[bot]'])
const ask = { question: 'Cap retries?', askOf: 'author' as const, why: 'It loops.' }

const note = (login: string, body: string): ThreadComment => ({
  author: { login },
  body,
  createdAt: 't',
  pullRequestReview: null,
  url: 'u',
})

const pull = (...threads: ReviewThread[]): PrConversation =>
  ({ reviewThreads: { nodes: threads } }) as unknown as PrConversation

const asked = (...replies: ThreadComment[]): ReviewThread =>
  ({
    id: 'Q1',
    isResolved: true,
    isOutdated: false,
    path: 'a.ts',
    line: 1,
    comments: { nodes: [note('bot[bot]', renderQuestionComment(ask)), ...replies] },
  }) as unknown as ReviewThread

describe('answeredQuestions', () => {
  it('lists a question this reviewer judged answered, with the author words', () => {
    const result = answeredQuestions(
      pull(
        asked(
          note('dev', 'Yes, <!-- x -->capped at 3.'),
          note('bot[bot]', `Answered: ok.\n\n${replyMarker('settled')}`),
        ),
      ),
      TRUSTED,
    )
    expect(result).toEqual([
      { question: 'Cap retries?', why: 'It loops.', answer: 'Yes, capped at 3.' },
    ])
  })

  it('cuts a long answer', () => {
    const [item] = answeredQuestions(
      pull(asked(note('dev', 'a'.repeat(400)), note('bot[bot]', replyMarker('settled')))),
      TRUSTED,
    )
    expect(item?.answer).toHaveLength(306)
    expect(item?.answer.endsWith(' [cut]')).toBe(true)
  })

  it('skips an open, unjudged, foreign or non-question thread', () => {
    const open = asked(note('dev', 'Later.'), note('bot[bot]', replyMarker('open')))
    const silent = asked(note('dev', 'Yes.'))
    const foreign = {
      ...asked(note('bot[bot]', replyMarker('settled'))),
      comments: {
        nodes: [note('dev', renderQuestionComment(ask)), note('bot[bot]', replyMarker('settled'))],
      },
    } as unknown as ReviewThread
    const finding = {
      ...asked(),
      comments: {
        nodes: [
          note('bot[bot]', '**[low · rules]** T\n\nbody'),
          note('bot[bot]', replyMarker('settled')),
        ],
      },
    } as unknown as ReviewThread
    const empty = { ...asked(), comments: { nodes: [] } } as unknown as ReviewThread
    expect(answeredQuestions(pull(open, silent, foreign, finding, empty), TRUSTED)).toEqual([])
  })

  it('reads at most ten', () => {
    const done = asked(note('dev', 'Yes.'), note('bot[bot]', replyMarker('settled')))
    expect(
      answeredQuestions(pull(...Array.from({ length: 12 }, () => done)), TRUSTED),
    ).toHaveLength(10)
  })
})
