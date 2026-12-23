import { describe, expect, it } from 'vitest'

import { HEAD } from '../pr/conversation-fake-io.mts'
import { postableGh } from '../pr/post-fake-io.mts'
import { runPrWrite, type PrWriteValues, type WRITES } from './command-pr-write.mts'

const files: Record<string, string> = {
  'review.json': JSON.stringify({ sha: HEAD, body: 'Fine.' }),
  'typo.json': JSON.stringify({ sha: HEAD, text: 'Fine.' }),
  'reply.md': 'Fixed.',
}

function setup() {
  const pull = postableGh()
  const writes: string[][] = []
  const gh = async (args: string[]) => {
    if (args[1] !== 'graphql' && !args.some((arg) => arg.endsWith('/replies'))) return pull.gh(args)
    writes.push(args)
    const comments = { nodes: [{ databaseId: 55 }] }
    const node = { comments, pullRequest: { reviews: { nodes: [] } } }
    return JSON.stringify({ data: { node } })
  }
  const run = (action: (typeof WRITES)[number], values: PrWriteValues) =>
    runPrWrite(action, { repo: 'o/r', pr: 7, gh }, values, async () => ['my-bot'], {
      readFile: (path) => files[path] as string,
    })
  return { run, pull, writes }
}

describe('runPrWrite', () => {
  it('posts the review in the file, or only shows it', async () => {
    const { run, pull } = setup()
    const values = { marker: 'mine', review: 'review.json' }
    expect(await run('post', { ...values, 'dry-run': true })).toMatchObject({ posted: false })
    expect(pull.sent).toEqual([])
    expect(await run('post', values)).toMatchObject({ posted: true })
    expect(pull.sent).toHaveLength(1)
  })

  it('replies with the text of the file, and resolves threads', async () => {
    const { run, writes } = setup()
    const values = { thread: ['T1'], 'body-file': 'reply.md' }
    expect(await run('reply', values)).toEqual({ replied: 'T1' })
    expect(writes.at(-1)).toContain('body=Fixed.')
    expect(await run('resolve', { thread: ['T1', 'T2'] })).toEqual({ resolved: ['T1', 'T2'] })
  })

  it.each<[(typeof WRITES)[number], PrWriteValues, string]>([
    ['post', { marker: 'mine' }, '--marker and --review'],
    ['post', { review: 'review.json' }, '--marker and --review'],
    ['post', { marker: 'mine', review: 'typo.json' }, 'unknown field `text`'],
    ['reply', { 'body-file': 'reply.md' }, 'needs --thread'],
    ['reply', { thread: ['T1'] }, '--body-file'],
    ['reply', { thread: ['T1', 'T2'], 'body-file': 'reply.md' }, 'one --thread'],
    ['resolve', {}, 'needs --thread'],
  ])('refuses %s %j', async (action, values, message) => {
    const { run, pull, writes } = setup()
    await expect(run(action, values)).rejects.toThrow(message)
    expect([...pull.sent, ...writes]).toEqual([])
  })
})
