import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PollLoop } from './poll-loop'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

/** A check that takes `ms` */
function slowCheck(ms: number): { check: () => Promise<void>; runs: () => number; atOnce: () => number } {
  let runs = 0
  let active = 0
  let most = 0
  return {
    check: async () => {
      runs++
      most = Math.max(most, ++active)
      await new Promise((r) => setTimeout(r, ms))
      active--
    },
    runs: () => runs,
    atOnce: () => most
  }
}

describe('PollLoop', () => {
  it('checks once per interval', async () => {
    const c = slowCheck(100)
    const loop = new PollLoop(c.check, 4000)
    loop.start()
    await vi.advanceTimersByTimeAsync(41_000)
    expect(c.runs()).toBe(10)
    loop.stop()
  })

  it('stays one loop when asked to check during a check', async () => {
    const c = slowCheck(1000)
    const loop = new PollLoop(c.check, 4000)
    loop.start()
    await vi.advanceTimersByTimeAsync(4500)
    expect(c.runs()).toBe(1)
    // Three pushes arrive while the check is under way: one more check follows, not three loops
    void loop.now()
    void loop.now()
    void loop.now()
    await vi.advanceTimersByTimeAsync(600)
    expect(c.runs()).toBe(2)
    await vi.advanceTimersByTimeAsync(1000)
    expect(vi.getTimerCount()).toBe(1)
    // From here on it is one check every 4 s (plus the second it takes) again
    const before = c.runs()
    await vi.advanceTimersByTimeAsync(50_000)
    expect(c.runs() - before).toBe(10)
    expect(c.atOnce()).toBe(1)
    expect(vi.getTimerCount()).toBeLessThanOrEqual(2)
    loop.stop()
  })

  it('checks at once when asked between checks, and waits a full interval after', async () => {
    const c = slowCheck(0)
    const loop = new PollLoop(c.check, 4000)
    loop.start()
    await vi.advanceTimersByTimeAsync(2000)
    void loop.now()
    await vi.advanceTimersByTimeAsync(0)
    expect(c.runs()).toBe(1)
    await vi.advanceTimersByTimeAsync(3999)
    expect(c.runs()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(c.runs()).toBe(2)
    loop.stop()
  })

  it('goes on after a check that fails, and ends when a check says so', async () => {
    let runs = 0
    const loop = new PollLoop(async () => {
      runs++
      if (runs === 1) throw new Error('offline')
      return runs < 3
    }, 4000)
    loop.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(runs).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
    // A push starts it again
    await loop.now()
    expect(runs).toBe(4)
    loop.stop()
  })

  it('does nothing once stopped', async () => {
    const c = slowCheck(1000)
    const loop = new PollLoop(c.check, 4000)
    loop.start()
    await vi.advanceTimersByTimeAsync(4500)
    void loop.now()
    loop.stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(c.runs()).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
