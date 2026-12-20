import { describe, expect, it } from 'vitest'

import { indexReviewFiles } from '../review-payload/index.mts'
import {
  buildReviews,
  DEFAULT_LIMITS,
  packBodies,
  placeFindings,
  placeQuestions,
} from './build.mts'
import type { Question } from './question.mts'
import type { ReviewInput, Finding } from './finding.mts'

const SHA = 'b'.repeat(40)
const index = indexReviewFiles([
  { filename: 'src/a.ts', patch: '@@ -1,3 +1,4 @@\n one\n+two\n three\n four\n' },
])

function f(overrides: Partial<Finding> = {}): Finding {
  return { pillar: 'rules', severity: 'low', title: 'T', body: 'B', ...overrides }
}

function input(findings: Finding[]): ReviewInput {
  return { effort: 'high', summary: '', skipped: [], findings, questions: [] }
}

describe('placeFindings', () => {
  it('places commentable findings and leaves the rest for the body', () => {
    const { comments, offDiff } = placeFindings(
      [
        f({ title: 'nopath' }),
        f({ title: 'pathonly', path: 'src/a.ts' }),
        f({ title: 'ok', severity: 'high', path: 'src/a.ts', line: 2 }),
        f({ title: 'ranged', path: 'src/a.ts', line: 3, startLine: 2 }),
        f({ title: 'unknown file', path: 'src/zzz.ts', line: 1 }),
        f({ title: 'left', path: 'src/a.ts', line: 1, side: 'LEFT' }),
      ],
      index,
    )
    expect(offDiff.map((x) => x.title)).toEqual(['nopath', 'pathonly', 'unknown file'])
    expect(comments.map((c) => `${c.path}:${c.side}:${c.line}`)).toEqual([
      'src/a.ts:RIGHT:2',
      'src/a.ts:RIGHT:3',
      'src/a.ts:LEFT:1',
    ])
    expect(comments[1]).toMatchObject({ start_line: 2, start_side: 'RIGHT' })
    expect(comments[0]?.body).toContain('**[high · non-blocking · rules]** ok')
  })
})

describe('packBodies', () => {
  it('joins blocks while they fit and splits otherwise', () => {
    expect(packBodies('head', ['a', 'b'], 100)).toEqual(['head\n\na\n\nb'])
    expect(packBodies('head', ['aaaa', 'bbbb'], 12)).toEqual(['head\n\naaaa', 'bbbb'])
  })

  it('truncates oversized blocks and an oversized first body', () => {
    const [first, second] = packBodies('h'.repeat(100), ['x'.repeat(100)], 80)
    expect(first).toHaveLength(80)
    expect(first).toContain('_(truncated to fit GitHub limits)_')
    expect(second).toContain('_(truncated to fit GitHub limits)_')
  })

  it('never uses a negative slice for tiny limits', () => {
    expect(packBodies('head', [], 3)[0]).toBe('\n\n_(truncated to fit GitHub limits)_')
  })
})

describe('buildReviews', () => {
  it('builds a single COMMENT review', () => {
    const reviews = buildReviews(
      input([f({ path: 'src/a.ts', line: 2 }), f({ title: 'off' })]),
      SHA,
      index,
    )
    expect(reviews).toHaveLength(1)
    expect(reviews[0]).toMatchObject({ event: 'COMMENT', commit_id: SHA })
    expect(reviews[0]?.comments).toHaveLength(1)
    expect(reviews[0]?.body).toContain('### Not on a diff line')
    expect(reviews[0]?.body).toContain('[low · non-blocking · rules] off')
  })

  it('lists each finding once: inline in its comment, otherwise in full in the body', () => {
    const [review] = buildReviews(
      input([
        f({ title: 'Anchored', path: 'src/a.ts', line: 2 }),
        f({ title: 'Unknown file', path: 'src/zzz.ts', line: 1 }),
        f({ title: 'No location' }),
      ]),
      SHA,
      index,
    )
    const body = review?.body ?? ''
    expect(review?.comments.map((c) => c.body)).toEqual([expect.stringContaining('Anchored')])
    expect(body).not.toContain('Anchored')
    expect(body).not.toMatch(/^- \*\*\[/mu)
    expect(body.match(/Unknown file/gu)).toHaveLength(1)
    expect(body.match(/No location/gu)).toHaveLength(1)
    expect(body).toContain('3 findings (3 low)')
  })

  it('omits the off-diff section when everything is placed', () => {
    const [review] = buildReviews(input([f({ path: 'src/a.ts', line: 2 })]), SHA, index)
    expect(review?.body).not.toContain('Not on a diff line')
  })

  it('puts the review id marker in every part, and none when there is no id', () => {
    const findings = [2, 3, 4].map((line) => f({ path: 'src/a.ts', line, title: `L${line}` }))
    const limits = { ...DEFAULT_LIMITS, maxComments: 2 }
    const marked = buildReviews({ ...input(findings), reviewId: 'abcdefgh-1' }, SHA, index, limits)
    for (const review of marked) {
      expect(review.body).toContain('<!-- final-review-id abcdefgh-1 -->')
    }
    expect(marked[0]?.body).toContain('<!-- final-review sha=')
    for (const review of buildReviews(input(findings), SHA, index, limits)) {
      expect(review.body).not.toContain('final-review-id')
    }
  })

  it('splits inline comments across parts', () => {
    const findings = [2, 3, 4].map((line) => f({ path: 'src/a.ts', line, title: `L${line}` }))
    const reviews = buildReviews(input(findings), SHA, index, {
      ...DEFAULT_LIMITS,
      maxComments: 2,
    })
    expect(reviews.map((r) => r.comments.length)).toEqual([2, 1])
    expect(reviews[1]?.body).toContain(`<!-- final-review-part sha=${SHA} part=2 -->`)
    expect(reviews[1]?.body).toContain('part 2 of 2')
    expect(reviews[1]?.body).toContain('Inline findings continued.')
  })

  it('splits long bodies into parts with empty comment lists', () => {
    const findings = [1, 2, 3].map((n) => f({ title: `off${n}`, body: 'z'.repeat(300) }))
    const reviews = buildReviews(input(findings), SHA, index, {
      maxComments: 50,
      maxBodyChars: 900,
    })
    expect(reviews.length).toBeGreaterThan(1)
    expect(reviews[1]?.comments).toEqual([])
    expect(reviews[1]?.body).toContain('part 2 of')
    expect(reviews[1]?.body).toContain('off')
  })
})

describe('question threads', () => {
  const ask = (overrides: Partial<Question> = {}): Question => ({
    question: 'Should retries cap?',
    askOf: 'author',
    why: 'It loops.',
    ...overrides,
  })
  const files = indexReviewFiles([
    { filename: 'docs/none.md' },
    { filename: 'src/a.ts', patch: '@@ -1,3 +1,4 @@\n one\n+two\n three\n four\n' },
    { filename: 'src/b.ts', patch: '@@ -1 +1 @@\n-x\n+y\n' },
  ])

  it('posts each author question on the first commentable line of the first changed file with one', () => {
    const comments = placeQuestions(
      [ask(), ask({ question: 'Second?' })],
      ['unknown.ts', 'docs/none.md', 'src/a.ts', 'src/b.ts'],
      files,
    )
    expect(comments.map((item) => `${item.path}:${item.side}:${item.line}`)).toEqual([
      'src/a.ts:RIGHT:1',
      'src/a.ts:RIGHT:1',
    ])
    expect(comments[0]?.body).toContain('<!-- final-review-question -->')
    expect(comments[1]?.body).toContain('Second?')
  })

  it('posts none for a product question, a standing one, or a pull request with no commentable file', () => {
    expect(placeQuestions([ask({ askOf: 'product' })], ['src/a.ts'], files)).toEqual([])
    expect(placeQuestions([{ ...ask(), standing: true }], ['src/a.ts'], files)).toEqual([])
    expect(placeQuestions([ask()], ['docs/none.md'], files)).toEqual([])
    expect(placeQuestions([ask()], [], files)).toEqual([])
  })

  it('carries the thread in the review beside the findings and keeps the body section', () => {
    const [review] = buildReviews(
      { ...input([f({ path: 'src/a.ts', line: 2 })]), questions: [ask()] },
      SHA,
      files,
      DEFAULT_LIMITS,
      ['src/a.ts'],
    )
    expect(review?.comments.map((item) => item.line)).toEqual([2, 1])
    expect(review?.body).toContain('### Questions')
    expect(review?.body).toContain(
      'Comment because of 1 open question for the author. A reply in its thread gets a re-check.',
    )
  })

  it('leaves the question in the body only when no changed file is given', () => {
    const [review] = buildReviews({ ...input([]), questions: [ask()] }, SHA, files)
    expect(review?.comments).toEqual([])
    expect(review?.body).toContain('### Questions')
  })
})
