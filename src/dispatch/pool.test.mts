import { describe, expect, it } from 'vitest'

import { fakeIo, request } from './dispatch-fake-io.mts'
import { runPool } from './pool.mts'

const NO_PICKUP = { open: () => false, read: async () => [] }

describe('runPool', () => {
  it('lets the runs already started finish before it throws a failure of its own bookkeeping', async () => {
    let open!: () => void
    const gate = new Promise<void>((resolve) => (open = resolve))
    const { io, calls } = fakeIo({ gate })
    const finished: number[] = []
    const requests = [1, 2, 3, 4].map((pr) => request(pr))
    const order = new Map(requests.map((item) => [`acme/widgets#${item.pr}`, null]))
    const outcome = runPool(requests, 3, io, order, NO_PICKUP, (done) => {
      finished.push(done.request.pr)
      if (done.request.pr === 1) throw new Error('outbox full')
    }).then(
      () => 'resolved',
      (error: Error) => error.message,
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
    // Three runs are in flight; nothing has been reported while they are blocked.
    expect(calls.map((call) => call.pr)).toEqual([1, 2, 3])
    open()
    await expect(outcome).resolves.toBe('outbox full')
    // The two other started runs finished and were reported; the fourth never started.
    expect(finished.toSorted((a, b) => a - b)).toEqual([1, 2, 3])
    expect(calls.map((call) => call.pr)).toEqual([1, 2, 3])
  })
})
