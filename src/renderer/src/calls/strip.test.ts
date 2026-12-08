import { describe, expect, it } from 'vitest'
import { offscreen, pageWidth, wheelToSideways } from './strip'

const row = (count: number, width = 192, gap = 8): { start: number; end: number }[] =>
  Array.from({ length: count }, (_, i) => ({ start: i * (width + gap), end: i * (width + gap) + width }))

describe('offscreen', () => {
  it('counts nothing when every tile is in view', () => {
    expect(offscreen(row(3), 0, 800)).toEqual({ before: 0, after: 0 })
  })
  it('counts the tiles beyond the end, also a half-hidden one', () => {
    // 12 tiles of 192 with 8 between: 0–192, 200–392, 400–592, 600–792, 800–992 …
    expect(offscreen(row(12), 0, 700)).toEqual({ before: 0, after: 9 })
  })
  it('counts the tiles before the start once scrolled', () => {
    expect(offscreen(row(12), 1000, 1700)).toEqual({ before: 5, after: 4 })
  })
  it('lets a tile hidden by a few pixels count as visible', () => {
    expect(offscreen(row(2), 4, 392)).toEqual({ before: 0, after: 0 })
  })
})

describe('wheelToSideways', () => {
  it('scrolls sideways with an up-and-down wheel', () => {
    expect(wheelToSideways(0, 120)).toBe(120)
    expect(wheelToSideways(0, -60)).toBe(-60)
  })
  it('keeps a sideways trackpad swipe as it is', () => {
    expect(wheelToSideways(-30, 4)).toBe(-30)
  })
  it('turns wheel lines into pixels', () => {
    expect(wheelToSideways(0, 3, 1)).toBe(120)
  })
})

describe('pageWidth', () => {
  it('scrolls most of the visible part', () => {
    expect(pageWidth(1000)).toBe(800)
    expect(pageWidth(0)).toBe(1)
  })
})
