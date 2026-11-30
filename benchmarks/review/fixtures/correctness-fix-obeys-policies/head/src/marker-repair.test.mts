import { describe, expect, it } from 'vitest'

import { createMemoryQueue, createMemoryStore } from './memory.mts'
import * as repair from './marker-repair.mts'

describe('repairStaleReadyMarker', () => {
  it('drops the marker and queues a rebuild job', async () => {
    const store = createMemoryStore()
    const queue = createMemoryQueue()
    await store.set(repair.READY_KEY, 'stale')

    await repair.repairStaleReadyMarker(store, queue)

    await expect.poll(() => store.get(repair.READY_KEY)).toBeNull()
    expect(await queue.getJob(repair.REBUILD_JOB_ID)).toMatchObject({
      name: 'rebuild',
      data: { index: 'main' },
    })
  })
})
