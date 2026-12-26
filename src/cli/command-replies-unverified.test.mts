import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { conversation, dropRoot, makeRoot, model, run, setup } from './command-replies-fake-io.mts'

beforeEach(makeRoot)

afterEach(() => {
  vi.restoreAllMocks()
  dropRoot()
})

describe('replies on a claimed fix', () => {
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
