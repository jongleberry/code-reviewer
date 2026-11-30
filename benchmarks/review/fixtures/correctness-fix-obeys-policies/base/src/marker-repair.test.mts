import { describe, expect, it, vi } from 'vitest'

import { createMemoryQueue, createMemoryStore } from './memory.mts'
import * as repair from './marker-repair.mts'

describe('repairStaleReadyMarker', () => {
  it('drops the marker and asks for a rebuild', async () => {
    const store = createMemoryStore()
    const queue = createMemoryQueue()
    await store.set(repair.READY_KEY, 'stale')
    const addSpy = vi.spyOn(queue, 'add')

    await repair.repairStaleReadyMarker(store, queue)

    expect(addSpy).toHaveBeenCalledWith(
      'rebuild',
      { index: 'main' },
      { jobId: repair.REBUILD_JOB_ID },
    )
    expect(await store.get(repair.READY_KEY)).toBeNull()
  })
})
