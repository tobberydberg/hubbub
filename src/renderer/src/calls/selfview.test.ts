import { describe, expect, it } from 'vitest'
import { clampInto, cornerAfterKey, nearestCorner, selfViewWanted } from './selfview'

describe('selfViewWanted', () => {
  it('follows Settings until changed in the call', () => {
    expect(selfViewWanted('sharing', true, null)).toBe(true)
    expect(selfViewWanted('sharing', false, null)).toBe(false)
    expect(selfViewWanted('always', false, null)).toBe(true)
    expect(selfViewWanted('off', true, null)).toBe(false)
  })
  it('lets the choice made in the call win', () => {
    expect(selfViewWanted('off', true, true)).toBe(true)
    expect(selfViewWanted('always', true, false)).toBe(false)
  })
})

describe('nearestCorner', () => {
  it('snaps to the corner the middle of the tile is closest to', () => {
    expect(nearestCorner(10, 10, 200, 112, 1000, 600)).toBe('top-left')
    expect(nearestCorner(700, 20, 200, 112, 1000, 600)).toBe('top-right')
    expect(nearestCorner(20, 450, 200, 112, 1000, 600)).toBe('bottom-left')
    expect(nearestCorner(780, 480, 200, 112, 1000, 600)).toBe('bottom-right')
  })
})

describe('cornerAfterKey', () => {
  it('moves to the neighbouring corner', () => {
    expect(cornerAfterKey('bottom-left', 'ArrowUp')).toBe('top-left')
    expect(cornerAfterKey('bottom-left', 'ArrowRight')).toBe('bottom-right')
    expect(cornerAfterKey('top-right', 'ArrowDown')).toBe('bottom-right')
    expect(cornerAfterKey('top-right', 'ArrowLeft')).toBe('top-left')
    expect(cornerAfterKey('top-right', 'x')).toBe('top-right')
  })
})

describe('clampInto', () => {
  it('keeps the tile inside the area', () => {
    expect(clampInto(-20, 900, 200, 112, 1000, 600)).toEqual({ x: 0, y: 488 })
    expect(clampInto(500, 200, 200, 112, 1000, 600)).toEqual({ x: 500, y: 200 })
  })
})
