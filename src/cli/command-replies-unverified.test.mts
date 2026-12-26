import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MAX_CANDIDATES } from '../review/replies/select.mts'
import {
  comment,
  conversation,
  dropRoot,
  makeRoot,
  model,
  run,
  setup,
} from './command-replies-fake-io.mts'

beforeEach(makeRoot)

afterEach(() => {
  vi.restoreAllMocks()
  dropRoot()
})

const claim = (thread: string) => ({ thread, outcome: 'unverified', why: 'No diff shows it.' })
const settled = (thread: string) => ({ thread, outcome: 'settled', why: 'Declared.' })

describe('replies on a claimed fix', () => {
  it('leaves its place to the threads behind the limit on the next run', async () => {
    const pull = conversation({ threads: MAX_CANDIDATES + 1 })
    const ids = pull.reviewThreads.nodes.map((thread) => thread.id)
    const last = ids.at(-1)!
    const fake = setup({ pull, answer: model(ids.slice(0, MAX_CANDIDATES).map(claim)) })
    expect(await run(fake)).toMatchObject({ outcome: 'noop', replied: [], attention: [] })

    fake.deps.exec.mockResolvedValue(model([settled(last)]))
    const second = await run(fake)
    expect(second).toMatchObject({ outcome: 'applied', replied: [last] })
    expect(second.unjudged.map((item) => item.thread)).toEqual(ids.slice(0, MAX_CANDIDATES))
  })

  it('is judged again once the author adds a reply', async () => {
    const pull = conversation({})
    const fake = setup({ pull, answer: model([claim('T1')]) })
    await run(fake)
    expect(await run(fake)).toMatchObject({ outcome: 'noop', unjudged: [{ thread: 'T1' }] })
    expect(fake.deps.exec).toHaveBeenCalledTimes(1)

    pull.reviewThreads.nodes[0]!.comments.nodes.push(comment('dev', 'It is declared.'))
    fake.deps.exec.mockResolvedValue(model([settled('T1')]))
    expect(await run(fake)).toMatchObject({ outcome: 'applied', replied: ['T1'] })
  })

  it('says so when the replies could not be recorded', async () => {
    const fake = setup({ answer: model([claim('T1')]) })
    const write = fake.deps.writeFile.getMockImplementation()!
    fake.deps.writeFile.mockImplementation((path: string, text: string) => {
      if (path.endsWith('replies-unverified.json')) throw new Error('disk full')
      write(path, text)
    })
    expect(await run(fake)).toMatchObject({
      outcome: 'noop',
      attention: [expect.stringContaining('disk full')],
    })
  })

  it('posts nothing for a claimed fix with no diff to check it, and still answers the others', async () => {
    const why = 'the reply claims a fix, and there is no diff since the review to check it against'
    const claim = { thread: 'T1', outcome: 'unverified', why: 'No diff shows it.' }
    const only = setup({ answer: model([claim]) })
    expect(await run(only)).toMatchObject({
      outcome: 'noop',
      reason: 'reply assessment incomplete',
      judged: [],
      unjudged: [{ thread: 'T1', why }],
      costUsd: 0.02,
    })
    expect(only.reply).not.toHaveBeenCalled()

    const both = setup({
      pull: conversation({ threads: 2 }),
      answer: model([claim, { thread: 'T2', outcome: 'settled', why: 'Declared.' }]),
    })
    expect(await run(both)).toMatchObject({
      outcome: 'applied',
      // The unchecked finding still counts, so the verdict stays.
      verdictAfter: 'Request Changes',
      replied: ['T2'],
      resolved: ['T2'],
      unjudged: [{ thread: 'T1', why }],
    })
  })
})
