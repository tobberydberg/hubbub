import { describe, expect, it } from 'vitest'
import { PULL_FULL, PULL_GAP, PULL_IDLE, pullDone, pullProgress, pullWheel, wheelPixels } from './mail-pull'

const run = (events: { deltaY: number; scrollTop: number; at: number }[]) =>
  events.reduce((s, e) => pullWheel(s, e), PULL_IDLE)

describe('pull to refresh', () => {
  it('fills the ring while scrolling up at the top, and checks when full', () => {
    const steps = Array.from({ length: 10 }, (_, i) => ({ deltaY: -40, scrollTop: 0, at: i * 16 }))
    const s = run(steps)
    expect(s.gesture).toBe('pulling')
    expect(pullProgress(s)).toBe(1)
    expect(pullDone(s)).toBe(true)
    const half = run(steps.slice(0, 3))
    expect(pullProgress(half)).toBeCloseTo((3 * 40 * 0.5) / PULL_FULL)
    expect(pullDone(half)).toBe(false)
  })

  it('never starts from a scroll that began below the top', () => {
    // Scrolling up from further down, reaching the top and going on (momentum too)
    const s = run([
      { deltaY: -40, scrollTop: 300, at: 0 },
      { deltaY: -40, scrollTop: 100, at: 16 },
      ...Array.from({ length: 20 }, (_, i) => ({ deltaY: -40, scrollTop: 0, at: 32 + i * 16 }))
    ])
    expect(s.gesture).toBe('scrolling')
    expect(pullDone(s)).toBe(false)
    expect(pullProgress(s)).toBe(0)
  })

  it('starts a new gesture after a pause', () => {
    const scrolled = run([{ deltaY: -40, scrollTop: 50, at: 0 }])
    const s = pullWheel(scrolled, { deltaY: -40, scrollTop: 0, at: PULL_GAP + 50 })
    expect(s.gesture).toBe('pulling')
  })

  it('scrolling down at the top doesn’t pull, and scrolling back gives it up', () => {
    expect(run([{ deltaY: 40, scrollTop: 0, at: 0 }]).gesture).toBe('scrolling')
    const s = run([
      { deltaY: -40, scrollTop: 0, at: 0 },
      { deltaY: 40, scrollTop: 0, at: 16 },
      { deltaY: 40, scrollTop: 0, at: 32 }
    ])
    expect(s.gesture).toBe('scrolling')
  })

  it('reads lines and pages as pixels', () => {
    expect(wheelPixels(-3, 1)).toBe(-48)
    expect(wheelPixels(1, 2, 500)).toBe(500)
    expect(wheelPixels(-12, 0)).toBe(-12)
  })
})
