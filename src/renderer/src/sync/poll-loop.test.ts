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

  it('asks for its interval anew for every wait', async () => {
    let runs = 0
    let interval = 4000
    const loop = new PollLoop(
      async () => void runs++,
      () => interval
    )
    loop.start()
    await vi.advanceTimersByTimeAsync(1000)
    // The wait under way stays; the next one is the new interval
    interval = 10_000
    await vi.advanceTimersByTimeAsync(3000)
    expect(runs).toBe(1)
    await vi.advanceTimersByTimeAsync(9999)
    expect(runs).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(runs).toBe(2)
    loop.stop()
  })

  it('waits the new interval from the last check when it changes, at once when that is past', async () => {
    let runs = 0
    let interval = 300_000
    const loop = new PollLoop(
      async () => void runs++,
      () => interval
    )
    loop.start()
    await vi.advanceTimersByTimeAsync(20_000)
    interval = 30_000
    loop.retime()
    await vi.advanceTimersByTimeAsync(9999)
    expect(runs).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(runs).toBe(1)
    // Longer again: the check due in 30 s now waits 5 minutes after the last one
    await vi.advanceTimersByTimeAsync(20_000)
    interval = 300_000
    loop.retime()
    await vi.advanceTimersByTimeAsync(279_999)
    expect(runs).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(runs).toBe(2)
    // Shorter than the time since the last check: at once
    await vi.advanceTimersByTimeAsync(60_000)
    interval = 30_000
    loop.retime()
    await vi.advanceTimersByTimeAsync(0)
    expect(runs).toBe(3)
    loop.stop()
  })

  it('stays ended after a check said so, whatever the interval does', async () => {
    let runs = 0
    const loop = new PollLoop(async () => {
      runs++
      return false
    }, 4000)
    loop.start()
    await vi.advanceTimersByTimeAsync(4000)
    loop.retime()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(runs).toBe(1)
    loop.stop()
  })

  it('starts once: starting a loop that runs changes nothing', async () => {
    const c = slowCheck(0)
    const loop = new PollLoop(c.check, 4000)
    void loop.now()
    loop.start()
    loop.start()
    await vi.advanceTimersByTimeAsync(3999)
    expect(c.runs()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(c.runs()).toBe(2)
    expect(vi.getTimerCount()).toBe(1)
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
