import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// How often a server is asked, by the push server, the window and whether the computer is used; the
// table the owner chose (2026-12-15).

const h = vi.hoisted(() => ({
  focused: true,
  visibility: 'visible',
  listeners: {} as Record<string, (() => void)[]>
}))

let pace: typeof import('./pace')
let call: typeof import('@renderer/store/call').useCall

beforeEach(async () => {
  h.focused = true
  h.visibility = 'visible'
  h.listeners = {}
  const on = (type: string, fn: () => void): void => void (h.listeners[type] ??= []).push(fn)
  vi.stubGlobal('window', { addEventListener: on, removeEventListener: () => undefined })
  vi.stubGlobal('document', {
    hasFocus: () => h.focused,
    get visibilityState() {
      return h.visibility
    },
    addEventListener: on,
    removeEventListener: () => undefined
  })
  vi.resetModules()
  pace = await import('./pace')
  call = (await import('@renderer/store/call')).useCall
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const fire = (type: string): void => {
  for (const fn of h.listeners[type] ?? []) fn()
}

describe('the intervals', () => {
  const MIN = 60_000
  it.each([
    // push, attention, notifications, rooms on screen, rooms of other servers
    [true, 'focused', 5 * MIN, 15_000, 30_000],
    [true, 'visible', 5 * MIN, 15_000, 30_000],
    [true, 'away', 5 * MIN, 5 * MIN, 5 * MIN],
    [false, 'focused', 30_000, 15_000, 30_000],
    [false, 'visible', 60_000, 30_000, 30_000],
    [false, 'away', 5 * MIN, 5 * MIN, 5 * MIN]
  ] as const)('push %s, window %s: notifications %i ms, rooms %i ms on screen, %i ms not', (...row) => {
    const [push, attention, notifications, onScreen, other] = row
    expect(pace.notificationsInterval(push, attention)).toBe(notifications)
    expect(pace.roomsInterval(push, attention, true)).toBe(onScreen)
    expect(pace.roomsInterval(push, attention, false)).toBe(other)
  })
})

describe('attention', () => {
  it('is in use with the focus, visible without it, away when hidden', () => {
    expect(pace.attention()).toBe('focused')
    h.focused = false
    expect(pace.attention()).toBe('visible')
    h.visibility = 'hidden'
    expect(pace.attention()).toBe('away')
  })

  it('is away while the computer isn’t used, unless you are in a call', () => {
    pace.setComputerIdle(true)
    expect(pace.attention()).toBe('away')
    call.setState({ active: { accountId: 'acc', token: 'room1' } as never })
    expect(pace.attention()).toBe('focused')
    call.setState({ active: null })
    pace.setComputerIdle(false)
    expect(pace.attention()).toBe('focused')
  })

  it('tells of each change, once', () => {
    const seen: string[] = []
    const stop = pace.watchAttention((now, before) => seen.push(`${before}>${now}`))
    h.focused = false
    fire('blur')
    fire('blur')
    h.visibility = 'hidden'
    fire('visibilitychange')
    h.visibility = 'visible'
    h.focused = true
    fire('visibilitychange')
    pace.setComputerIdle(true)
    call.setState({ active: { accountId: 'acc', token: 'room1' } as never })
    call.setState({ active: null })
    pace.setComputerIdle(false)
    expect(seen).toEqual([
      'focused>visible',
      'visible>away',
      'away>focused',
      'focused>away',
      'away>focused',
      'focused>away',
      'away>focused'
    ])
    stop()
    pace.setComputerIdle(true)
    expect(seen).toHaveLength(7)
  })
})

describe('paced', () => {
  it('runs every time while someone looks, at most every 5 minutes while nobody does', () => {
    vi.useFakeTimers()
    let runs = 0
    const job = pace.paced(() => void runs++)
    job()
    job()
    expect(runs).toBe(2)
    h.visibility = 'hidden'
    for (let i = 0; i < 9; i++) {
      vi.advanceTimersByTime(30_000)
      job()
    }
    // 4.5 minutes after the last run: not yet
    expect(runs).toBe(2)
    vi.advanceTimersByTime(30_000)
    job()
    expect(runs).toBe(3)
    h.visibility = 'visible'
    job()
    expect(runs).toBe(4)
  })
})
