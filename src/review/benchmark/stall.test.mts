import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { watchStall } from './stall.mts'

const fakeChild = () => ({
  stdout: new EventEmitter(),
  stderr: new EventEmitter(),
  kill: vi.fn(() => true),
})
type Child = ReturnType<typeof fakeChild>
const watch = (child: Child, ms: number, onStall: () => void) =>
  watchStall(child as unknown as Parameters<typeof watchStall>[0], ms, onStall)

describe('watchStall', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports the stall and kills a child that writes nothing', () => {
    const child = fakeChild()
    const onStall = vi.fn()
    watch(child, 60_000, onStall)
    vi.advanceTimersByTime(59_999)
    expect(child.kill).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onStall).toHaveBeenCalledTimes(1)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('outlives the stall window while stdout or stderr keep writing', () => {
    const child = fakeChild()
    const onStall = vi.fn()
    watch(child, 60_000, onStall)
    for (let i = 0; i < 10; i += 1) {
      vi.advanceTimersByTime(50_000)
      ;(i % 2 === 0 ? child.stdout : child.stderr).emit('data', 'x')
    }
    expect(child.kill).not.toHaveBeenCalled()
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('stops watching when told the child ended', () => {
    const child = fakeChild()
    const stop = watch(child, 60_000, vi.fn())
    stop()
    vi.advanceTimersByTime(600_000)
    expect(child.kill).not.toHaveBeenCalled()
  })

  it('still times a child that has no output streams', () => {
    const child = { stdout: null, stderr: null, kill: vi.fn(() => true) }
    watchStall(child, 60_000, vi.fn())
    vi.advanceTimersByTime(60_000)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })
})
