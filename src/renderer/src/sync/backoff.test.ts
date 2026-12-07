import { afterEach, describe, expect, it, vi } from 'vitest'
import { BACKOFF_MAX, retryAfterMs, retryDelay, watchWake } from './backoff'

const mid = { random: () => 0.5 }

describe('retryDelay', () => {
  it('is the usual interval while all is well', () => {
    expect(retryDelay(10_000, 0)).toBe(10_000)
  })

  it('doubles with every further failure, up to five minutes', () => {
    const waits = [1, 2, 3, 4, 5, 6, 7, 20].map((n) => retryDelay(10_000, n, mid))
    expect(waits).toEqual([10_000, 20_000, 40_000, 80_000, 160_000, BACKOFF_MAX, BACKOFF_MAX, BACKOFF_MAX])
  })

  it('spreads the wait by a fifth either way', () => {
    expect(retryDelay(10_000, 3, { random: () => 0 })).toBe(32_000)
    expect(retryDelay(10_000, 3, { random: () => 1 })).toBe(48_000)
    for (let i = 0; i < 50; i++) {
      const wait = retryDelay(30_000, 2)
      expect(wait).toBeGreaterThanOrEqual(48_000)
      expect(wait).toBeLessThanOrEqual(72_000)
    }
  })

  it('waits as long as the server asked, when that is longer', () => {
    expect(retryDelay(10_000, 1, { ...mid, retryAfterMs: 120_000 })).toBe(120_000)
    expect(retryDelay(10_000, 4, { ...mid, retryAfterMs: 5_000 })).toBe(80_000)
    expect(retryDelay(10_000, 0, { retryAfterMs: 60_000 })).toBe(60_000)
  })
})

describe('retryAfterMs', () => {
  it('reads seconds and dates', () => {
    expect(retryAfterMs('120')).toBe(120_000)
    expect(retryAfterMs(' 5 ')).toBe(5_000)
    const now = Date.parse('2026-12-07T10:00:00Z')
    expect(retryAfterMs('Mon, 07 Dec 2026 10:01:00 GMT', now)).toBe(60_000)
    expect(retryAfterMs('Mon, 07 Dec 2026 09:00:00 GMT', now)).toBe(0)
  })

  it('caps what a server can ask for, and ignores what it can’t read', () => {
    expect(retryAfterMs('86400')).toBe(15 * 60_000)
    expect(retryAfterMs('soon')).toBeUndefined()
    expect(retryAfterMs(undefined)).toBeUndefined()
    expect(retryAfterMs('')).toBeUndefined()
  })
})

describe('watchWake', () => {
  afterEach(() => vi.useRealTimers())

  it('notices that the computer slept, and nothing while it is awake', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'))
    const woke = vi.fn()
    const stop = watchWake(woke)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(woke).not.toHaveBeenCalled()
    // A hidden window's timers run late, by up to a minute
    vi.setSystemTime(Date.now() + 60_000)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(woke).not.toHaveBeenCalled()
    // The lid was closed for twenty minutes: the clock jumps, the next tick is that late
    vi.setSystemTime(Date.now() + 20 * 60_000)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(woke).toHaveBeenCalledTimes(1)
    expect(woke.mock.calls[0][0]).toBeGreaterThanOrEqual(20 * 60_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(woke).toHaveBeenCalledTimes(1)
    stop()
    vi.setSystemTime(Date.now() + 20 * 60_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(woke).toHaveBeenCalledTimes(1)
  })
})
