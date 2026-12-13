import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { watchStall } from './stall.mts'

const fakeChild = () => ({
  exitCode: null,
  signalCode: null,
  stdout: new PassThrough(),
  stderr: new PassThrough(),
  kill: vi.fn(() => true),
})

describe('watchStall', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reports the stall and kills a child that writes nothing', () => {
    const child = fakeChild()
    const watcher = watchStall(child, 60_000)
    vi.advanceTimersByTime(59_999)
    expect(child.kill).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(watcher.state).toBe('stalled')
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('outlives the stall window while stdout or stderr keep writing', () => {
    const child = fakeChild()
    const watcher = watchStall(child, 60_000)
    for (let i = 0; i < 10; i += 1) {
      vi.advanceTimersByTime(50_000)
      ;(i % 2 === 0 ? child.stdout : child.stderr).emit('data', 'x')
    }
    expect(child.kill).not.toHaveBeenCalled()
    expect(watcher.state).toBe('working')
    vi.advanceTimersByTime(60_000)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('stops watching when told the child ended', () => {
    const child = fakeChild()
    const watcher = watchStall(child, 60_000)
    watcher.stop()
    vi.advanceTimersByTime(600_000)
    expect(child.kill).not.toHaveBeenCalled()
  })

  it('closes inherited pipes without escalating after the child exits', () => {
    const child = { ...fakeChild(), exitCode: null as number | null }
    const watcher = watchStall(child, undefined, (line) => line === 'done')
    child.stdout.write('done\n')
    vi.advanceTimersByTime(30_000)
    child.exitCode = 0
    vi.advanceTimersByTime(5_000)
    expect(child.kill.mock.calls).toEqual([['SIGTERM']])
    expect(child.stdout.destroyed).toBe(true)
    expect(child.stderr.destroyed).toBe(true)
    watcher.stop()
  })

  it('still times a child that has no output streams', () => {
    const child = {
      exitCode: null,
      signalCode: null,
      stdout: null,
      stderr: null,
      kill: vi.fn(() => true),
    }
    watchStall(child, 60_000)
    vi.advanceTimersByTime(60_000)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })
})
