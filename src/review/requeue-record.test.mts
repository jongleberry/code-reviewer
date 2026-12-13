import { describe, expect, it } from 'vitest'

import { fileStore } from './requeue-fake-io.mts'
import {
  REQUEUE_RECORD_MAX_AGE_MS,
  clearRequeue,
  readClaimOptions,
  takeRequeue,
  writeRequeue,
} from './requeue-record.mts'

const PULL = { repo: 'Acme/Widgets', pr: 4 }
const HEAD = 'a'.repeat(40)
const T0 = new Date('2026-12-01T08:00:00.000Z')

describe('requeue record', () => {
  it('keeps a newer retry when the previous run finishes', () => {
    let now = T0
    const store = fileStore(() => now)
    writeRequeue(store, PULL, null, { hold: true })
    const previous = readClaimOptions(store, PULL)
    now = new Date(T0.getTime() + 1000)
    writeRequeue(store, PULL, null, { focusPoints: ['new check'] })
    expect(previous).toMatchObject({ hold: true })
    previous?.finish()
    expect(readClaimOptions(store, PULL)).toMatchObject({ focusPoints: ['new check'] })
  })

  it('is taken once, then gone', () => {
    const store = fileStore(() => T0)
    writeRequeue(store, PULL, HEAD)
    expect(takeRequeue(store, PULL)).toBe(true)
    expect(takeRequeue(store, PULL)).toBe(false)
  })

  it('belongs to one pull request, however the repository is cased', () => {
    const store = fileStore(() => T0)
    writeRequeue(store, PULL, undefined)
    expect(takeRequeue(store, { repo: 'acme/widgets', pr: 5 })).toBe(false)
    expect(takeRequeue(store, { repo: 'acme/widgets', pr: 4 })).toBe(true)
  })

  it('is refused and deleted once it is older than the limit', () => {
    let now = T0
    const store = fileStore(() => now)
    writeRequeue(store, PULL, HEAD)
    now = new Date(T0.getTime() + REQUEUE_RECORD_MAX_AGE_MS + 1)
    expect(takeRequeue(store, PULL)).toBe(false)
    expect([...store.files.values()]).toEqual([''])
  })

  it('expires the event without losing the hold or requested checks', () => {
    let now = T0
    const store = fileStore(() => now)
    const retry = { hold: true, focusPoints: ['check the queue'] }
    writeRequeue(store, PULL, null, retry)
    now = new Date(T0.getTime() + REQUEUE_RECORD_MAX_AGE_MS + 1)
    expect(takeRequeue(store, PULL)).toBe(false)
    expect(readClaimOptions(store, PULL)).toMatchObject(retry)
  })

  it('is still good at the limit', () => {
    let now = T0
    const store = fileStore(() => now)
    writeRequeue(store, PULL, HEAD)
    now = new Date(T0.getTime() + REQUEUE_RECORD_MAX_AGE_MS)
    expect(takeRequeue(store, PULL)).toBe(true)
  })

  it('is refused and deleted when it cannot be read', () => {
    const store = fileStore(() => T0)
    writeRequeue(store, PULL, HEAD)
    const [path] = [...store.files.keys()] as [string]
    store.files.set(path, '{not json')
    expect(takeRequeue(store, PULL)).toBe(false)
    expect(store.files.get(path)).toBe('')
  })

  it('is withdrawn by clearRequeue', () => {
    const store = fileStore(() => T0)
    writeRequeue(store, PULL, HEAD)
    clearRequeue(store, PULL)
    expect(takeRequeue(store, PULL)).toBe(false)
  })

  it('is refused when the head is the one it gave up on, and accepted when it moved', () => {
    const store = fileStore(() => T0)
    writeRequeue(store, PULL, HEAD)
    expect(takeRequeue(store, PULL, HEAD)).toBe(false)
    writeRequeue(store, PULL, HEAD)
    expect(takeRequeue(store, PULL, 'b'.repeat(40))).toBe(true)
    writeRequeue(store, PULL, undefined)
    expect(takeRequeue(store, PULL, HEAD)).toBe(true)
  })
})
