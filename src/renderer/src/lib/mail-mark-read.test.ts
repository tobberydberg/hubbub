import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markReadDelay, migrateMarkRead, startReadTimer } from './mail-mark-read'

describe('markReadDelay', () => {
  it('right away, after 3 or 10 seconds, or never by itself', () => {
    expect(markReadDelay('open')).toBe(0)
    expect(markReadDelay('3s')).toBe(3000)
    expect(markReadDelay('10s')).toBe(10000)
    expect(markReadDelay('manual')).toBeNull()
    // Something unknown: the default
    expect(markReadDelay(undefined)).toBe(3000)
  })
})

describe('migrateMarkRead', () => {
  it('keeps "manually", and moves the old default to 3 seconds', () => {
    expect(migrateMarkRead('manual')).toBe('manual')
    expect(migrateMarkRead('open')).toBe('3s')
    expect(migrateMarkRead(undefined)).toBe('3s')
  })
})

describe('startReadTimer', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('marks read after the delay of reading', () => {
    const done = vi.fn()
    startReadTimer({ delay: 3000, counting: () => true, gone: () => false, done })
    vi.advanceTimersByTime(2750)
    expect(done).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(done).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(10000)
    expect(done).toHaveBeenCalledTimes(1)
  })
  it('counts only while the window has focus, and goes on where it was', () => {
    const done = vi.fn()
    let focused = true
    startReadTimer({ delay: 3000, counting: () => focused, gone: () => false, done })
    vi.advanceTimersByTime(2000)
    focused = false
    vi.advanceTimersByTime(60000)
    expect(done).not.toHaveBeenCalled()
    focused = true
    vi.advanceTimersByTime(1000)
    expect(done).toHaveBeenCalledTimes(1)
  })
  it('stops when another message is opened, or by its stop', () => {
    const done = vi.fn()
    let other = false
    startReadTimer({ delay: 3000, counting: () => true, gone: () => other, done })
    vi.advanceTimersByTime(2000)
    other = true
    vi.advanceTimersByTime(5000)
    expect(done).not.toHaveBeenCalled()
    const stop = startReadTimer({ delay: 3000, counting: () => true, gone: () => false, done })
    vi.advanceTimersByTime(1000)
    stop()
    vi.advanceTimersByTime(5000)
    expect(done).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
