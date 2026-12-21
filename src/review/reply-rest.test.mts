import { describe, expect, it, vi } from 'vitest'

import { execError } from '../gh-cli/fixtures/exec-error.mts'
import { PendingReviewError } from './github-failure.mts'
import { replyInThread } from './reply-rest.mts'

const TARGET = { repo: 'acme/widgets', pr: 4 }
const before = (pending?: number) =>
  JSON.stringify({
    data: {
      node: {
        comments: { nodes: [{ databaseId: 555 }] },
        pullRequest: { reviews: { nodes: pending === undefined ? [] : [{ databaseId: pending }] } },
      },
    },
  })
const latest = (...bodies: string[]) =>
  JSON.stringify({ data: { node: { comments: { nodes: bodies.map((body) => ({ body })) } } } })
const isPost = (args: readonly string[]) => args.includes('POST')

describe('replyInThread', () => {
  it('sends nothing while this identity holds a pending review', async () => {
    const run = vi.fn(async (_args: readonly string[]) => before(77))
    const reply = replyInThread(TARGET, run, 'T1', 'body')
    await expect(reply).rejects.toBeInstanceOf(PendingReviewError)
    await expect(reply).rejects.toThrow(
      'pending review (id 77) is on the pull request, so no reply',
    )
    expect(run).toHaveBeenCalledOnce()
  })

  it('asks for the pending review and the root comment in one read-only query', async () => {
    const run = vi.fn(async (_args: readonly string[]) => before())
    await replyInThread(TARGET, run, 'T1', 'body')
    const query = (run.mock.calls[0]?.[0] ?? []).join(' ')
    expect(query).toContain('reviews(states: PENDING')
    expect(query).not.toContain('mutation')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('rethrows a permanent failure without reading the thread again', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Validation Failed (HTTP 422)')
      return before()
    })
    await expect(replyInThread(TARGET, run, 'T1', 'body')).rejects.toThrow('Command failed')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('counts a reply as sent when a failed POST landed anyway', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Bad Gateway (HTTP 502)')
      return run.mock.calls.length === 1 ? before() : latest('other', ' body \n')
    })
    await expect(replyInThread(TARGET, run, 'T1', 'body')).resolves.toBeUndefined()
    expect(run).toHaveBeenCalledTimes(3)
    expect(run.mock.calls.filter(([args]) => isPost(args))).toHaveLength(1)
  })

  it('reports, and never resends, a failed POST that did not land', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Bad Gateway (HTTP 502)')
      return run.mock.calls.length === 1 ? before() : latest('other')
    })
    await expect(replyInThread(TARGET, run, 'T1', 'body')).rejects.toThrow(
      'the reply failed (gh: Bad Gateway (HTTP 502)) and is not in the thread',
    )
    expect(run.mock.calls.filter(([args]) => isPost(args))).toHaveLength(1)
  })

  it("names GitHub's error for a multi-line reply that ends in a marker", async () => {
    const body = 'Done.\n<!-- final-review-reply state=settled -->'
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Bad Gateway (HTTP 502)\n')
      return run.mock.calls.length === 1 ? before() : latest('other')
    })
    await expect(replyInThread(TARGET, run, 'T1', body)).rejects.toThrow(
      'the reply failed (gh: Bad Gateway (HTTP 502)) and is not in the thread',
    )
  })

  it('says the outcome is unknown when the thread cannot be read after a failed POST', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Bad Gateway (HTTP 502)')
      if (run.mock.calls.length > 1) throw new Error('read failed')
      return before()
    })
    await expect(replyInThread(TARGET, run, 'T1', 'body')).rejects.toThrow(
      'could not be read to check whether it landed; it was not sent again',
    )
    expect(run.mock.calls.filter(([args]) => isPost(args))).toHaveLength(1)
  })

  it('treats a thread with no comment nodes as not landed', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Bad Gateway (HTTP 502)')
      return run.mock.calls.length === 1
        ? before()
        : JSON.stringify({ data: { node: { comments: { nodes: [{}] } } } })
    })
    await expect(replyInThread(TARGET, run, 'T1', 'body')).rejects.toThrow('is not in the thread')
  })

  it('reads a thread that comes back without its comments as unknown, not as not landed', async () => {
    const run = vi.fn(async (args: readonly string[]) => {
      if (isPost(args)) throw execError(args, 'gh: Bad Gateway (HTTP 502)')
      return run.mock.calls.length === 1 ? before() : JSON.stringify({ data: { node: null } })
    })
    await expect(replyInThread(TARGET, run, 'T1', 'body')).rejects.toThrow(
      'could not be read to check whether it landed',
    )
  })

  it('sends nothing when the pending-review list is missing from the response', async () => {
    for (const node of [null, { comments: { nodes: [{ databaseId: 555 }] } }]) {
      const run = vi.fn(async (_args: readonly string[]) => JSON.stringify({ data: { node } }))
      await expect(replyInThread(TARGET, run, 'T1', 'body')).rejects.toThrow(
        'thread T1 could not be read to check for a pending review',
      )
      expect(run).toHaveBeenCalledOnce()
    }
  })
})
