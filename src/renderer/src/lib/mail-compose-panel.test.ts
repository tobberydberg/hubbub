import { afterEach, describe, expect, it, vi } from 'vitest'
import { BIG_STEP, STEP, clampPlace, keepPlace, keptPlace, nudge, readPlace } from './mail-compose-panel'

const panel = { width: 600, height: 500 }

describe('where the composer floats', () => {
  it('stays where it was put when it fits there', () => {
    expect(clampPlace({ x: 100, y: 50 }, panel, { width: 1200, height: 800 })).toEqual({ x: 100, y: 50 })
  })

  it('is kept inside Mail when the window gets smaller, or it was dragged past the edge', () => {
    expect(clampPlace({ x: 900, y: 600 }, panel, { width: 1000, height: 700 })).toEqual({ x: 392, y: 192 })
    expect(clampPlace({ x: -300, y: -40 }, panel, { width: 1000, height: 700 })).toEqual({ x: 8, y: 8 })
  })

  it('keeps its header in reach when Mail is smaller than it', () => {
    expect(clampPlace({ x: 200, y: 200 }, panel, { width: 400, height: 300 })).toEqual({ x: 8, y: 8 })
  })

  it('moves with the arrow keys, further with Shift, and Home puts it back in its corner', () => {
    const at = { x: 100, y: 100 }
    expect(nudge(at, 'ArrowLeft')).toEqual({ x: 100 - STEP, y: 100 })
    expect(nudge(at, 'ArrowRight', true)).toEqual({ x: 100 + BIG_STEP, y: 100 })
    expect(nudge(at, 'ArrowUp')).toEqual({ x: 100, y: 100 - STEP })
    expect(nudge(at, 'ArrowDown', true)).toEqual({ x: 100, y: 100 + BIG_STEP })
    expect(nudge(at, 'Home')).toBe('dock')
    expect(nudge(at, 'a')).toBeNull()
  })
})

describe('remembering the place', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads only a place', () => {
    expect(readPlace('{"x":10,"y":20}')).toEqual({ x: 10, y: 20 })
    for (const bad of [null, 'nope', '{"x":"10","y":2}', '{"x":1}', 'null']) expect(readPlace(bad)).toBeNull()
  })

  it('keeps it, and forgets it when it goes back to its corner', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k)
    })
    keepPlace({ x: 10.4, y: 20.6 })
    expect(keptPlace()).toEqual({ x: 10, y: 21 })
    keepPlace(null)
    expect(keptPlace()).toBeNull()
  })

  it('does without when the window’s storage can’t be used', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      }
    })
    expect(keptPlace()).toBeNull()
    expect(() => keepPlace({ x: 1, y: 1 })).not.toThrow()
  })
})
