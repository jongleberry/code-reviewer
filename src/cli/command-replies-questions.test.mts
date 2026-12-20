import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReportData } from '../review/run/report.mts'
import type { PrConversation } from '../review/context-query.mts'
import { renderQuestionComment } from '../review/question.mts'
import { renderHeader } from '../review/render.mts'
import { APP, HEAD } from '../run/fake-deps.mts'
import {
  comment,
  conversation,
  dropRoot,
  makeRoot,
  model,
  run,
  setup,
  VALUES,
} from './command-replies-fake-io.mts'
import { replyMarker } from '../review/replies/marker.mts'
import { runRepliesCommand } from './command-replies.mts'
import { replyText } from './command-replies-write.mts'

const ASKED = {
  question: 'Does bun load a nested config?',
  askOf: 'author' as const,
  why: 'It decides the fix.',
}

beforeEach(makeRoot)

afterEach(() => {
  vi.restoreAllMocks()
  dropRoot()
})

/** The verdict the saved report.json records for the replies step, . */
function recorded(fake: ReturnType<typeof setup>) {
  const report = JSON.parse(readFileSync(join(fake.runDir, 'report.json'), 'utf8')) as ReportData
  return { verdictAfter: report.replies?.at(-1)?.verdictAfter }
}

/** A Comment review with one medium finding in a thread and one author question in its own thread. */
function asking(options: { reply?: string; head?: string; also?: boolean } = {}): PrConversation {
  const pull = conversation({ verdict: 'Comment', severity: 'medium', replies: [] })
  pull.reviews.nodes[0]!.body = renderHeader(
    {
      effort: 'high',
      summary: '',
      skipped: [],
      findings: [],
      questions: [ASKED, ...(options.also === true ? [OTHER] : [])],
    },
    HEAD,
  )
  pull.reviewThreads.nodes.push({
    id: 'Q1',
    isResolved: false,
    isOutdated: false,
    path: 'a.ts',
    line: 1,
    comments: {
      nodes: [
        comment(APP, renderQuestionComment(ASKED), true),
        ...(options.reply === undefined ? [] : [comment('dev', options.reply)]),
      ],
    },
  })
  if (options.head !== undefined) pull.headRefOid = options.head
  return pull
}

const OTHER = { question: 'Is bun pinned?', askOf: 'author' as const, why: 'It decides the lock.' }

const answered = model([{ thread: 'Q1', outcome: 'answered', why: 'It says the config loads.' }])

describe('replies on an author question', () => {
  it('turns Comment into Approve on the same head, replies in the thread and resolves it', async () => {
    const fake = setup({
      pull: asking({ reply: 'Yes, it loads nested configs.' }),
      answer: answered,
    })
    expect(await run(fake)).toMatchObject({
      outcome: 'applied',
      verdictBefore: 'Comment',
      verdictAfter: 'Approve',
      event: 'APPROVE',
      replied: ['Q1'],
      resolved: ['Q1'],
    })
    const [posted] = fake.io.postReview.mock.calls[0] ?? []
    expect(posted?.body).toContain('answered "Does bun load a nested config?"')
    expect(posted?.body).not.toContain('### Questions')
    expect(posted?.comments ?? []).toEqual([])
    expect(fake.reply).toHaveBeenCalledWith('Q1', expect.stringContaining('Answered: It says'))
  })

  it('writes the Answered reply before the review that resolves the thread', async () => {
    const fake = setup({
      pull: asking({ reply: 'Yes, it loads nested configs.' }),
      answer: answered,
    })
    await run(fake)
    expect(fake.reply.mock.invocationCallOrder[0]).toBeLessThan(
      fake.io.postReview.mock.invocationCallOrder[0] as number,
    )
  })

  it('keeps the question open, and posts no review, when the Answered reply fails', async () => {
    const fake = setup({
      pull: asking({ reply: 'Yes, it loads nested configs.' }),
      answer: answered,
      replyFails: true,
    })
    const line = await run(fake)
    expect(line).toMatchObject({
      outcome: 'applied',
      verdictAfter: 'Comment',
      replied: [],
      resolved: [],
      reviewUrl: null,
    })
    expect(line.attention).toContain('no reply in thread Q1: reply denied')
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(fake.graphql).not.toHaveBeenCalled()
    const saved = recorded(fake)
    expect(saved.verdictAfter).toBe('Comment')
  })

  it('posts the verdict the other judgments allow, with the unanswered question still open', async () => {
    const pull = conversation({ verdict: 'Request Changes', severity: 'blocking' })
    pull.reviews.nodes[0]!.body = renderHeader(
      {
        effort: 'high',
        summary: '',
        skipped: [],
        findings: [
          {
            pillar: 'congruence',
            severity: 'blocking',
            title: 'Option removed',
            body: 'The option was removed.',
            path: 'a.ts',
            line: 3,
          },
        ],
        questions: [ASKED],
      },
      HEAD,
    )
    pull.reviewThreads.nodes.push({
      id: 'Q1',
      isResolved: false,
      isOutdated: false,
      path: 'a.ts',
      line: 1,
      comments: {
        nodes: [
          comment(APP, renderQuestionComment(ASKED), true),
          comment('dev', 'Yes, it loads nested configs.'),
        ],
      },
    })
    const fake = setup({
      pull,
      answer: model([
        { thread: 'T1', outcome: 'settled', why: 'Declared.' },
        { thread: 'Q1', outcome: 'answered', why: 'It says the config loads.' },
      ]),
    })
    fake.reply.mockImplementation(async (thread) => {
      if (thread === 'Q1') throw new Error('reply denied')
    })
    const line = await run(fake)
    expect(line).toMatchObject({
      outcome: 'applied',
      event: 'COMMENT',
      verdictAfter: 'Comment',
      replied: ['T1'],
    })
    const [posted] = fake.io.postReview.mock.calls[0] ?? []
    const saved = recorded(fake)
    expect(saved.verdictAfter).toBe('Comment')
    expect(posted?.body).not.toContain('answered "Does bun')
    expect(posted?.body).toContain('Does bun load a nested config?')
    // The question is carried, so its thread stays open for the next run.
    expect(fake.graphql.mock.calls.flat().join(' ')).not.toContain('Q1')
  })

  it('reports an earlier question thread the new review could not resolve', async () => {
    const fake = setup({
      pull: asking({ reply: 'Yes, it loads nested configs.' }),
      answer: answered,
      reviews: ['earlier'],
      resolveFails: true,
    })
    const line = await run(fake)
    expect(line.attention).toEqual(
      expect.arrayContaining([
        expect.stringContaining('earlier question threads were not resolved'),
      ]),
    )
  })

  it('posts the lowered verdict on a rerun after the review post failed behind the Answered reply', async () => {
    const first = setup({
      pull: asking({ reply: 'Yes, it loads nested configs.' }),
      answer: answered,
      postFails: true,
    })
    await expect(run(first)).rejects.toThrow('GitHub is down')
    expect(first.reply).toHaveBeenCalledWith('Q1', expect.stringContaining('Answered:'))
    // The rerun reads the thread as the first run left it: answered, with no new comment.
    const left = asking({ reply: 'Yes, it loads nested configs.' })
    left.reviewThreads.nodes[1]?.comments.nodes.push(
      comment(APP, `Answered: It says the config loads.\n\n${replyMarker('settled')}`, true),
    )
    const again = setup({ pull: left, reviews: ['earlier'] })
    expect(await run(again)).toMatchObject({
      outcome: 'applied',
      verdictBefore: 'Comment',
      verdictAfter: 'Approve',
      event: 'APPROVE',
      replied: [],
    })
    expect(again.deps.exec).not.toHaveBeenCalled()
    const [posted] = again.io.postReview.mock.calls[0] ?? []
    expect(posted?.body).toContain('answered "Does bun load a nested config?"')
  })

  it('reports the local login when a rerun only posts the lowered verdict', async () => {
    const left = asking({ reply: 'Yes.' })
    left.reviewThreads.nodes[1]?.comments.nodes.push(
      comment(APP, `Answered: ok.\n\n${replyMarker('settled')}`, true),
    )
    const fake = setup({ pull: left, reviews: ['earlier'], authMode: 'gh' })
    const line = await run(fake)
    expect(line).toMatchObject({ outcome: 'applied', event: 'APPROVE' })
    expect(line.attention).toContain('calls use the local gh login')
  })

  it('reports the local login when the head moves after the Answered reply was written', async () => {
    const fake = setup({
      pull: asking({ reply: 'Yes, it loads nested configs.' }),
      answer: answered,
      authMode: 'gh',
    })
    const head = await fake.io.headSha()
    let reads = 0
    fake.io.headSha.mockImplementation(async () => {
      if (fake.deps.exec.mock.calls.length > 0) reads += 1
      return reads >= 2 ? 'f'.repeat(40) : head
    })
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    expect(await runRepliesCommand(VALUES, fake.deps as never)).toBe(13)
    const printed = JSON.parse(String(write.mock.calls[0]?.[0]))
    expect(printed).toMatchObject({ outcome: 'error', attention: ['calls use the local gh login'] })
    expect(fake.reply).toHaveBeenCalledTimes(1)
  })

  it('checks nothing out when a moved head has only an answered question to read', async () => {
    const moved = 'c'.repeat(40)
    const left = asking({ reply: 'Yes.', head: moved })
    left.reviewThreads.nodes[1]?.comments.nodes.push(
      comment(APP, `Answered: ok.\n\n${replyMarker('settled')}`, true),
    )
    const fake = setup({ pull: left, reviews: ['earlier'], newHead: moved })
    expect(await run(fake)).toMatchObject({
      outcome: 'noop',
      reason: 'no thread has a new reply by the pull request author',
    })
    expect(fake.deps.exec).not.toHaveBeenCalled()
  })

  it('does nothing on a rerun when another question still holds Comment', async () => {
    const left = asking({ reply: 'Yes.', also: true })
    left.reviewThreads.nodes[1]?.comments.nodes.push(
      comment(APP, `Answered: ok.\n\n${replyMarker('settled')}`, true),
    )
    const fake = setup({ pull: left, reviews: ['earlier'] })
    expect(await run(fake)).toMatchObject({ outcome: 'noop' })
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })

  it('keeps Comment, and posts no review, while the question stays open', async () => {
    const open = model([{ thread: 'Q1', outcome: 'open', why: 'It promises an answer later.' }])
    const fake = setup({ pull: asking({ reply: 'Will check.' }), answer: open })
    expect(await run(fake)).toMatchObject({
      outcome: 'applied',
      verdictBefore: 'Comment',
      verdictAfter: 'Comment',
      replied: ['Q1'],
      resolved: [],
    })
    expect(fake.io.postReview).not.toHaveBeenCalled()
    expect(fake.reply).toHaveBeenCalledWith('Q1', expect.stringContaining('Still open:'))
  })

  it('answers the thread on a moved head but keeps the verdict and posts no review', async () => {
    const moved = 'c'.repeat(40)
    const fake = setup({
      pull: asking({ reply: 'Fixed in abc.', head: moved }),
      answer: answered,
      newHead: moved,
    })
    expect(await run(fake)).toMatchObject({
      outcome: 'applied',
      verdictAfter: 'Comment',
      replied: ['Q1'],
      resolved: ['Q1'],
    })
    expect(fake.io.postReview).not.toHaveBeenCalled()
  })
})

describe('replyText for a question', () => {
  it('says an answered question was answered, not settled', () => {
    const base = { thread: 'T', severity: 'low', why: 'Because.', question: true } as const
    expect(replyText({ ...base, outcome: 'settled' })).toBe(
      'Answered: Because.\n\n<!-- final-review-reply state=settled -->',
    )
    expect(replyText({ ...base, outcome: 'open' })).toContain('Still open: Because.')
  })
})
