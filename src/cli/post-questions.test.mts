import { describe, expect, it, vi } from 'vitest'

import type { ReviewInput } from '../review/finding.mts'
import { idMarker } from '../review/markers.mts'
import { renderQuestionComment, type Question } from '../review/question.mts'
import { resolveStaleQuestions } from './post-questions.mts'

const asked: Question = { question: 'Cap retries?', askOf: 'author', why: 'It loops.' }
const input = (questions: Question[]): ReviewInput =>
  ({ effort: 'high', summary: '', skipped: [], findings: [], questions }) as ReviewInput
const outcome = { confirmed: true, landedReviewId: 'new-review' }

function setup(options: { fails?: boolean } = {}) {
  const conversation = {
    reviews: { nodes: [{ id: 'R2', body: idMarker('new-review') }] },
    reviewThreads: {
      nodes: ['T1', 'T2'].map((id, at) => ({
        id,
        isResolved: false,
        comments: {
          nodes: [
            {
              author: { login: 'bot[bot]' },
              body: renderQuestionComment(asked),
              pullRequestReview: { id: at === 0 ? 'R1' : 'R2' },
            },
          ],
        },
      })),
    },
  }
  const gh = vi.fn(async (_args: readonly string[]) => {
    if (options.fails === true) throw new Error('denied')
    return ''
  })
  const deps = {
    createIo: () => ({ trustedAuthors: async () => new Set(['bot[bot]']) }),
    createAnswerIo: () => ({ conversation: async () => conversation }),
    runner: () => gh,
  }
  return { deps: deps as never, gh }
}
const pull = { repo: 'acme/widgets', pr: 4 }

describe('resolveStaleQuestions', () => {
  it('resolves the earlier thread of a question a new review asks again, not the new one', async () => {
    const { deps, gh } = setup()
    expect(await resolveStaleQuestions(deps, pull, input([asked]), outcome, new Set())).toEqual({
      staleQuestions: { resolved: ['T1'] },
    })
    expect(gh).toHaveBeenCalledTimes(1)
    expect(gh.mock.calls[0]?.[0].join(' ')).toContain('id=T1')
  })

  it('does nothing for a review that is not confirmed or has no id', async () => {
    const { deps, gh } = setup()
    expect(
      await resolveStaleQuestions(deps, pull, input([]), { confirmed: false }, new Set()),
    ).toEqual({})
    expect(
      await resolveStaleQuestions(deps, pull, input([]), { confirmed: true }, new Set()),
    ).toEqual({})
    expect(gh).not.toHaveBeenCalled()
  })

  it('reads nothing for a first review of this reviewer', async () => {
    const { deps, gh } = setup()
    const first = { ...outcome, firstReview: true as const }
    expect(await resolveStaleQuestions(deps, pull, input([asked]), first, new Set())).toEqual({})
    expect(gh).not.toHaveBeenCalled()
  })

  it('says nothing when no thread is stale', async () => {
    const { deps, gh } = setup()
    const carried = [{ ...asked, standing: true }]
    expect(await resolveStaleQuestions(deps, pull, input(carried), outcome, new Set())).toEqual({})
    expect(gh).toHaveBeenCalledTimes(0)
  })

  it('reports a failure without throwing', async () => {
    const { deps } = setup({ fails: true })
    expect(await resolveStaleQuestions(deps, pull, input([]), outcome, new Set())).toEqual({
      staleQuestions: {
        resolved: [],
        problem: 'earlier question threads were not resolved: denied',
      },
    })
    const text = setup()
    ;(text.deps as { runner: () => unknown }).runner = () => async () => {
      throw 'plain'
    }
    expect(
      await resolveStaleQuestions(text.deps, pull, input([]), outcome, new Set()),
    ).toMatchObject({
      staleQuestions: { problem: expect.stringContaining('plain') },
    })
  })
})
