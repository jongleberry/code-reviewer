import { describe, expect, it } from 'vitest'

import type { ReviewThread, ThreadComment } from '../context-query.mts'
import { repliesOf } from '../context/thread-replies.mts'
import { newReplies } from './thread-read.mts'

const TRUSTED = new Set(['reviewer-app'])
const REPLIED_AT = '2026-11-01T01:00:00Z'

const comment = (login: string, body: string): ThreadComment => ({
  url: 'https://example.test/c/1',
  author: { login },
  body,
  createdAt: REPLIED_AT,
  pullRequestReview: null,
})

const thread = (reply: string): ReviewThread => ({
  id: 'PRT_1',
  isResolved: false,
  isOutdated: false,
  path: 'a.ts',
  line: 3,
  comments: { totalCount: 2, nodes: [comment('reviewer-app', 'finding'), comment('dev', reply)] },
})

describe('a long reply that a full review was given', () => {
  it.each([
    ['ends with its rebuttal', `${'context '.repeat(100)}so this is intended.`],
    ['is longer than either reader is shown', 'long '.repeat(1000)],
  ])('shows the review all the reply judge would read when it %s', (_name, body) => {
    const given = repliesOf(thread(body), TRUSTED).replies.map((reply) => reply.text)
    const judged = newReplies(thread(body), 'dev', TRUSTED, undefined).replies
    expect(given).toHaveLength(1)
    expect(given).toEqual(judged.map((reply) => reply.text))
    expect(newReplies(thread(body), 'dev', TRUSTED, REPLIED_AT).replies).toEqual([])
  })
})
