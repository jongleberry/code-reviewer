import { describe, expect, it } from 'vitest'

import { replyToThread, resolveThreads } from './threads.mts'

function threadGh() {
  const writes: string[][] = []
  const gh = async (args: string[]) => {
    if (args.some((arg) => arg.includes('states: PENDING'))) {
      const comments = { nodes: [{ databaseId: 55 }] }
      const node = { comments, pullRequest: { reviews: { nodes: [] } } }
      return JSON.stringify({ data: { node } })
    }
    writes.push(args)
    return ''
  }
  return { writes, config: { repo: 'o/r', pr: 7, gh } }
}

describe('replyToThread', () => {
  it('replies under the first comment of the thread', async () => {
    const { writes, config } = threadGh()
    await replyToThread(config, 'T1', 'Fixed.')
    expect(writes).toHaveLength(1)
    expect(writes[0]).toContain('repos/o/r/pulls/7/comments/55/replies')
    expect(writes[0]).toContain('body=Fixed.')
  })

  it.each([
    [' ', 'needs text'],
    [`token: ${'ghp_'}${'a1B2'.repeat(9)}`, 'Possible secret'],
  ])('sends nothing for %j', async (body, message) => {
    const { writes, config } = threadGh()
    await expect(replyToThread(config, 'T1', body)).rejects.toThrow(message)
    expect(writes).toEqual([])
  })
})

it('resolves each thread', async () => {
  const { writes, config } = threadGh()
  expect(await resolveThreads(config, ['T1', 'T2'])).toEqual(['T1', 'T2'])
  const ids = writes.map((args) => args.find((arg) => arg.startsWith('id=')))
  expect(ids).toEqual(['id=T1', 'id=T2'])
})
