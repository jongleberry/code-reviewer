import type { JobQueue, KeyValueStore } from './memory.mts'

export const READY_KEY = 'index:ready'
export const REBUILD_JOB_ID = 'rebuild:index'

/** Starts a rebuild job and never lets its failure reach the caller. */
async function enqueueRebuildBestEffort(queue: JobQueue): Promise<void> {
  try {
    await queue.add('rebuild', { index: 'main' }, { jobId: REBUILD_JOB_ID })
  } catch {
    // A rebuild is retried by the next repair.
  }
}

/** Drops a stale ready marker and asks for a rebuild, so the next reader rebuilds the index. */
export async function repairStaleReadyMarker(store: KeyValueStore, queue: JobQueue): Promise<void> {
  void enqueueRebuildBestEffort(queue)
  await store.delete(READY_KEY)
}
