import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../review/index.mts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../review/index.mts')>()),
  abortReview: vi.fn(async () => ({ added: [] })),
}))

import { abortReview } from '../review/index.mts'
import { fileStore } from '../review/requeue-fake-io.mts'
import { readClaimOptions, takeRequeue, writeRequeue } from '../review/requeue-record.mts'
import { runLoopCommand } from './command-loop.mts'
import { fakeDeps } from './command-loop-fake-io.mts'

const TARGET = { repo: 'acme/widgets', pr: 4 }
const target = () => TARGET
const HEAD = 'a'.repeat(40)

afterEach(() => void vi.clearAllMocks())

function withStore() {
  const { deps } = fakeDeps()
  const store = fileStore(() => new Date())
  deps.tracker = () => store
  return { deps, store }
}

describe('abort --requeue', () => {
  it('records the requeue so wait offers the pull request', async () => {
    const { deps, store } = withStore()
    await runLoopCommand('abort', { requeue: true, recordHead: HEAD }, target, deps)
    expect(JSON.parse([...store.files.values()][0] as string)).toMatchObject({ head: HEAD })
    expect(takeRequeue(store, TARGET)).toBe(true)
  })

  it('carries a restored request through a moving-head requeue', async () => {
    const { deps, store } = withStore()
    const retry = { hold: true, focusPoints: ['check the queue'] }
    writeRequeue(store, TARGET, null, retry)
    expect(takeRequeue(store, TARGET)).toBe(true)
    await runLoopCommand('abort', { requeue: true, recordHead: HEAD }, target, deps)
    expect(takeRequeue(store, TARGET, 'b'.repeat(40))).toBe(true)
    expect(readClaimOptions(store, TARGET)).toMatchObject(retry)
  })

  it('leaves no record when the label step fails', async () => {
    const { deps, store } = withStore()
    vi.mocked(abortReview).mockRejectedValueOnce(new Error('labels are down'))
    await expect(runLoopCommand('abort', { requeue: true }, target, deps)).rejects.toThrow(
      'labels are down',
    )
    expect(takeRequeue(store, TARGET)).toBe(false)
  })

  it('keeps the retry options if the moving-head requeue fails', async () => {
    const { deps, store } = withStore()
    writeRequeue(store, TARGET, null, { hold: true })
    expect(takeRequeue(store, TARGET)).toBe(true)
    const failure = new Error('labels are down')
    vi.mocked(abortReview).mockRejectedValueOnce(failure)
    await expect(runLoopCommand('abort', { requeue: true }, target, deps)).rejects.toBe(failure)
    expect(takeRequeue(store, TARGET)).toBe(false)
    expect(readClaimOptions(store, TARGET)).toMatchObject({ hold: true })
  })

  it('records nothing without --requeue', async () => {
    const { deps, store } = withStore()
    await runLoopCommand('abort', {}, target, deps)
    expect(store.files.size).toBe(0)
  })
})
