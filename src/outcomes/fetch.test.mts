import { describe, expect, it } from 'vitest'

import { fetchPull } from './fetch.mts'
import { fakeGh, review, thread } from './github-fake-io.mts'
import { readReactions } from './reactions.mts'

const answer = (pull: object) => JSON.stringify({ data: { repository: { pullRequest: pull } } })

describe('fetchPull', () => {
  it.each(['reviews', 'reviewThreads'])('pages only %s when it has more results', async (field) => {
    const reviews = field === 'reviews' ? [review(1), review(2)] : [review(1)]
    const threads =
      field === 'reviewThreads' ? [thread({ id: 3 }), thread({ id: 4 })] : [thread({ id: 3 })]
    const gh = fakeGh({ 7: { reviews, threads, pageSize: 1 } })
    const pull = await fetchPull(gh.run, 'acme/widgets', 7)
    expect(gh.calls).toHaveLength(2)
    expect(gh.calls[1]).toContain('after=1')
    const query = gh.calls[1]?.find((arg) => arg.startsWith('query='))
    expect(query).toContain(field + '(')
    expect(query).not.toContain(field === 'reviews' ? 'reviewThreads(' : 'reviews(')
    expect(pull.reviews.map((item) => item.id)).toEqual(field === 'reviews' ? [1, 2] : [1])
    expect(pull.threads.map((item) => item.comments[0]?.id)).toEqual(
      field === 'reviewThreads' ? [3, 4] : [3],
    )
    expect(pull.truncated).toBe(false)
  })

  it.each([
    ['a branch of the repository', { name: 'topic' }, 'topic', null],
    ['a fork', { name: 'topic', fork: true }, 'refs/pull/7/head', null],
    ['a merged pull request', { name: 'topic', merge: 'abc1234' }, 'topic', 'abc1234'],
  ])(
    'reads the branch notes are saved under and the merge commit of %s',
    async (_, branch, saved, merge) => {
      const pull = await fetchPull(fakeGh({ 7: { branch } }).run, 'acme/widgets', 7)
      expect(pull).toMatchObject({ branch: saved, mergeCommit: merge })
    },
  )

  it.each([
    ['the default branch', 'main', true],
    ['another pull request branch', 'feature', false],
  ])('reads whether a pull request targets the default branch: %s', async (_, base, into) => {
    const pull = await fetchPull(
      fakeGh({ 7: { branch: { name: 'topic', base } } }).run,
      'acme/widgets',
      7,
    )
    expect(pull.intoDefault).toBe(into)
  })

  it('fills defaults for fields GitHub left out', async () => {
    const thread = { comments: { nodes: [{ pullRequestReview: { databaseId: 100 } }] } }
    const run = async () => answer({ reviews: { nodes: [{}] }, reviewThreads: { nodes: [thread] } })
    const pull = await fetchPull(run, 'acme/widgets', 7)
    expect(pull).toMatchObject({
      state: 'OPEN',
      head: '',
      branch: 'refs/pull/7/head',
      mergeCommit: null,
      intoDefault: false,
      truncated: false,
    })
    expect(pull.reviews).toEqual([
      {
        id: 0,
        state: '',
        body: '',
        url: null,
        author: null,
        reactions: { up: 0, down: 0, other: {} },
      },
    ])
    expect(pull.threads[0]).toMatchObject({
      resolved: false,
      outdated: false,
      comments: [
        { id: 0, body: '', path: null, startLine: null, endLine: null, oid: null, reviewId: 100 },
      ],
    })
  })

  it('reads nothing from an answer with no pull request', async () => {
    const pull = await fetchPull(async () => '{}', 'acme/widgets', 7)
    expect(pull).toMatchObject({ reviews: [], threads: [], truncated: false })
  })
})

describe('readReactions', () => {
  it('sums thumbs and keeps other reactions raw, skipping empty or malformed groups', () => {
    expect(
      readReactions([
        { content: 'THUMBS_UP', reactors: { totalCount: 2 } },
        { content: 'THUMBS_DOWN', reactors: { totalCount: 1 } },
        { content: 'HEART', reactors: { totalCount: 4 } },
        { content: 'HEART', reactors: { totalCount: 1 } },
        { content: 'EYES', reactors: { totalCount: 0 } },
        {},
        null,
      ]),
    ).toEqual({ up: 2, down: 1, other: { HEART: 5 } })
    expect(readReactions(undefined)).toEqual({ up: 0, down: 0, other: {} })
  })
})
