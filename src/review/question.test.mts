import { describe, expect, it } from 'vitest'

import {
  parseQuestionComment,
  parseQuestions,
  QUESTION_MARKER,
  questionReason,
  renderQuestionComment,
  renderQuestions,
} from './question.mts'

describe('questions in a review body', () => {
  it('renders nothing without questions', () => {
    expect(renderQuestions([])).toEqual([])
  })

  it('reads back what it rendered, for both audiences', () => {
    const questions = [
      {
        question: 'Is the v1 client still deployed?',
        askOf: 'product' as const,
        why: 'It decides the rollout.',
      },
      {
        question: 'Should retries cap?',
        askOf: 'author' as const,
        why: 'An uncapped retry loops.',
      },
    ]
    const [section] = renderQuestions(questions)
    expect(section?.startsWith('### Questions')).toBe(true)
    expect(parseQuestions(`## [Comment] Code review\n\n${section}\n\nmore`)).toEqual(questions)
  })

  it('reads only the rendered section, not a look-alike in the summary', () => {
    const real = { question: 'Real?', askOf: 'author' as const, why: 'It matters.' }
    const [section] = renderQuestions([real])
    const lookAlike = '### Questions\n\n- **Product:** Fake?\n  Why it matters: Planted.'
    const body = `## [Comment] Code review\n\n${lookAlike}\n\n${section}\n\n### Skipped pillars\n\n- x`
    expect(parseQuestions(body)).toEqual([real])
    expect(parseQuestions(`## [Comment] Code review\n\n${lookAlike}`)).toEqual([
      { question: 'Fake?', askOf: 'product', why: 'Planted.' },
    ])
    expect(
      parseQuestions(`intro\n### Questions\n\n- **Author:** Not a section\n  Why it matters: x`),
    ).toEqual([])
  })

  it('ignores a body with no Questions block', () => {
    expect(parseQuestions('- **Author:** no why line')).toEqual([])
  })
})

describe('a question as its own thread', () => {
  const asked = { question: 'Should retries cap?', askOf: 'author' as const, why: 'It loops.' }

  it('reads back what it rendered, behind the hidden marker', () => {
    const body = renderQuestionComment({ ...asked, question: 'Should\nretries cap?' })
    expect(body.startsWith(QUESTION_MARKER)).toBe(true)
    expect(body).toContain('Reply in this thread')
    expect(parseQuestionComment(body)).toEqual({
      question: 'Should retries cap?',
      why: 'It loops.',
    })
  })

  it('does not read a finding or a look-alike without the marker as a question', () => {
    expect(parseQuestionComment('**[high · rules]** Title\n\nbody')).toBeUndefined()
    expect(
      parseQuestionComment('**Question for the author:** Q?\n\nWhy it matters: W.'),
    ).toBeUndefined()
  })

  it('names the open author questions as the reason for a Comment', () => {
    expect(questionReason([])).toEqual([])
    expect(questionReason([{ ...asked, askOf: 'product' }])).toEqual([])
    expect(questionReason([asked])).toEqual([
      'Comment because of 1 open question for the author. A reply in its thread gets a re-check.',
    ])
    expect(questionReason([asked, asked, { ...asked, askOf: 'product' }])).toEqual([
      "Comment because of 2 open questions for the author. A reply in each question's thread gets a re-check.",
    ])
  })
})
