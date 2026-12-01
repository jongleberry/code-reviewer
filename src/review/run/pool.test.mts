import { describe, expect, it, vi } from 'vitest'

import { delay, pool } from './pool.mts'

describe('pool', () => {
  it('runs every item with at least one worker', async () => {
    const seen: number[] = []
    await pool([1, 2, 3], 0, async (n) => void seen.push(n))
    expect(seen).toEqual([1, 2, 3])
  })

  it('never has more than `jobs` items in flight', async () => {
    let active = 0
    let peak = 0
    await pool([1, 2, 3, 4, 5], 2, async () => {
      active += 1
      peak = Math.max(peak, active)
      await Promise.resolve()
      active -= 1
    })
    expect(peak).toBe(2)
  })
})

describe('delay', () => {
  it('resolves at once for no wait and after the wait otherwise', async () => {
    vi.useFakeTimers()
    try {
      let done = false
      const waiting = delay(50).then(() => (done = true))
      await delay(0)
      await vi.advanceTimersByTimeAsync(49)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await waiting
      expect(done).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
