import { harness as codex } from '../../harness/codex.mts'
import { fakeExec, request } from '../../harness/codex-fake-io.mts'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { commandIdleDetector } from '../../harness/codex-stall.mts'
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

  async function fullCodexTurn() {
    const exec = fakeExec('{"answer":4}')
    await codex.run(
      request({ effort: 'medium', stallTimeoutMs: 300_000, codexFullStallTimeoutMs: 600_000 }),
      exec,
    )
    const child = fakeChild()
    const watcher = watchStall(child, exec.mock.calls[0]?.[2]?.stallTimeoutMs)
    child.stdout.write('{"type":"item.completed","item":{"type":"command_execution"}}\n')
    return { child, watcher }
  }

  it('lets quiet Codex reasoning finish beyond the ordinary window', async () => {
    const { child, watcher } = await fullCodexTurn()
    vi.advanceTimersByTime(450_000)
    child.stdout.write('{"type":"item.completed","item":{"type":"agent_message"}}\n')
    vi.advanceTimersByTime(150_000)
    expect(child.kill).not.toHaveBeenCalled()
    watcher.stop()
  })

  it('stops a frozen Codex turn at the extended limit', async () => {
    const { child, watcher } = await fullCodexTurn()
    vi.advanceTimersByTime(600_000)
    expect(watcher.state).toBe('stalled')
    expect(child.kill).toHaveBeenCalledOnce()
  })

  describe('after a completed command', () => {
    const done = '{"type":"item.completed","item":{"type":"command_execution"}}\n'
    const message = '{"type":"item.completed","item":{"type":"agent_message"}}\n'
    const watch = () => {
      const child = fakeChild()
      const watcher = watchStall(child, 600_000, undefined, undefined, false, {
        ms: 120_000,
        completed: commandIdleDetector(),
      })
      return { child, watcher }
    }

    it('kills a step that goes quiet after a completed command at the shorter window', () => {
      const { child, watcher } = watch()
      child.stdout.write(done)
      vi.advanceTimersByTime(119_999)
      expect(child.kill).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(watcher.state).toBe('stalled')
      expect(watcher.stalledMs).toBe(120_000)
      expect(watcher.afterCompleted).toBe(true)
      expect(child.kill).toHaveBeenCalledTimes(1)
    })

    it('leaves a long gap that does not follow a completed command to the ordinary window', () => {
      const { child, watcher } = watch()
      child.stdout.write(done)
      child.stdout.write(message)
      vi.advanceTimersByTime(599_999)
      expect(child.kill).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(watcher.state).toBe('stalled')
      expect(watcher.afterCompleted).toBe(false)
    })

    it('waits for the command still running when two overlap and the first to finish goes quiet', () => {
      const { child, watcher } = watch()
      const line = (type: string, id: string) =>
        JSON.stringify({ type, item: { id, type: 'command_execution' } }) + '\n'
      child.stdout.write(line('item.started', 'item_1') + line('item.started', 'item_2'))
      child.stdout.write(line('item.completed', 'item_2'))
      vi.advanceTimersByTime(300_000)
      expect(child.kill).not.toHaveBeenCalled()
      child.stdout.write(line('item.completed', 'item_1'))
      vi.advanceTimersByTime(120_000)
      expect(watcher.state).toBe('stalled')
      expect(watcher.afterCompleted).toBe(true)
    })

    it('does not kill a step that keeps emitting after each command', () => {
      const { child, watcher } = watch()
      for (let i = 0; i < 20; i += 1) {
        child.stdout.write(done)
        vi.advanceTimersByTime(100_000)
        child.stdout.write(message)
      }
      expect(child.kill).not.toHaveBeenCalled()
      expect(watcher.state).toBe('working')
      watcher.stop()
    })

    it('does not count a partly written line or stderr as the end of a command', () => {
      const { child, watcher } = watch()
      child.stdout.write(done.slice(0, 20))
      vi.advanceTimersByTime(300_000)
      child.stderr.write('reconnecting')
      vi.advanceTimersByTime(299_999)
      expect(child.kill).not.toHaveBeenCalled()
      watcher.stop()
    })

    it('applies even when no overall stall limit is set', () => {
      const child = fakeChild()
      const watcher = watchStall(child, undefined, undefined, undefined, false, {
        ms: 120_000,
        completed: commandIdleDetector(),
      })
      vi.advanceTimersByTime(1_000_000)
      expect(child.kill).not.toHaveBeenCalled()
      child.stdout.write(done)
      vi.advanceTimersByTime(120_000)
      expect(watcher.state).toBe('stalled')
    })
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

  it('can ignore stderr, so a child that only prints reconnect notices still stalls', () => {
    const child = fakeChild()
    const watcher = watchStall(child, 60_000, undefined, undefined, false)
    for (let i = 0; i < 5; i += 1) {
      vi.advanceTimersByTime(10_000)
      child.stderr.emit('data', 'reconnecting')
    }
    vi.advanceTimersByTime(10_000)
    expect(watcher.state).toBe('stalled')
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('still resets on stdout when stderr is ignored', () => {
    const child = fakeChild()
    const watcher = watchStall(child, 60_000, undefined, undefined, false)
    vi.advanceTimersByTime(50_000)
    child.stdout.emit('data', '{}\n')
    vi.advanceTimersByTime(50_000)
    expect(child.kill).not.toHaveBeenCalled()
    watcher.stop()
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
