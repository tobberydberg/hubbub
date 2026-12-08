import { describe, expect, it } from 'vitest'
import { clampCursor, initialCursor, isArrow, moveCursor, neighbour, shiftedTimes } from './calendar-grid'

const at = (day: number, h = 0, m = 0): number => new Date(2026, 11, day, h, m).getTime()
// Monday 7 to Sunday 13 December 2026
const week = Array.from({ length: 7 }, (_, i) => at(7 + i))
const workweek = week.slice(0, 5)

describe('the cursor', () => {
  it('starts at now’s half hour when today shows, else at 9:00 on the first day', () => {
    expect(initialCursor(week, at(9, 14, 47), 'time')).toBe(at(9, 14, 30))
    expect(initialCursor(week, at(20, 14, 47), 'time')).toBe(at(7, 9))
    expect(initialCursor(week, at(9, 14, 47), 'month')).toBe(at(9))
    expect(initialCursor(week, at(20, 14, 47), 'month')).toBe(at(7))
  })

  it('stays on a shown day, on a whole half hour', () => {
    expect(clampCursor(at(8, 10, 40), week, 'time')).toBe(at(8, 10, 30))
    expect(clampCursor(at(20, 10, 40), week, 'time')).toBe(at(7, 10, 30))
    expect(clampCursor(at(8, 10, 40), week, 'month')).toBe(at(8))
    expect(clampCursor(at(20, 10, 40), week, 'month')).toBe(at(7))
  })

  it('moves by a half hour within the day, and stops at its ends', () => {
    expect(moveCursor('time', at(8, 10), 'ArrowDown', week)).toEqual({ cursor: at(8, 10, 30), leaves: 0 })
    expect(moveCursor('time', at(8, 10), 'ArrowUp', week)).toEqual({ cursor: at(8, 9, 30), leaves: 0 })
    expect(moveCursor('time', at(8, 0), 'ArrowUp', week).cursor).toBe(at(8, 0))
    expect(moveCursor('time', at(8, 23, 30), 'ArrowDown', week).cursor).toBe(at(8, 23, 30))
  })

  it('moves by a day at the same time, and says when it leaves the days shown', () => {
    expect(moveCursor('time', at(8, 10), 'ArrowRight', week)).toEqual({ cursor: at(9, 10), leaves: 0 })
    expect(moveCursor('time', at(7, 10), 'ArrowLeft', week)).toEqual({ cursor: at(6, 10), leaves: -1 })
    expect(moveCursor('time', at(13, 10), 'ArrowRight', week)).toEqual({ cursor: at(14, 10), leaves: 1 })
  })

  it('passes over the weekend when it isn’t shown', () => {
    expect(moveCursor('time', at(11, 10), 'ArrowRight', workweek, true)).toEqual({
      cursor: at(14, 10),
      leaves: 1
    })
    expect(moveCursor('time', at(14, 10), 'ArrowLeft', [at(14)], true)).toEqual({
      cursor: at(11, 10),
      leaves: -1
    })
  })

  it('moves by a day or a week in the month', () => {
    // Monday 30 November to Sunday 3 January
    const month = Array.from({ length: 35 }, (_, i) => at(i))
    expect(moveCursor('month', at(9), 'ArrowDown', month)).toEqual({ cursor: at(16), leaves: 0 })
    expect(moveCursor('month', at(9), 'ArrowUp', month)).toEqual({ cursor: at(2), leaves: 0 })
    expect(moveCursor('month', at(1), 'ArrowUp', month)).toEqual({ cursor: at(-6), leaves: -1 })
    expect(moveCursor('month', at(9), 'ArrowLeft', month).cursor).toBe(at(8))
    // A week ahead isn't held back by a hidden weekend
    expect(moveCursor('month', at(11), 'ArrowDown', month, true).cursor).toBe(at(18))
  })
})

describe('moving an event', () => {
  const timed = { start: at(8, 10), end: at(8, 11), allDay: false }
  const allDay = { start: at(8), end: at(9), allDay: true }

  it('by a half hour or a day in the day and week views', () => {
    expect(shiftedTimes('time', timed, 'ArrowDown')).toEqual({ start: at(8, 10, 30), end: at(8, 11, 30) })
    expect(shiftedTimes('time', timed, 'ArrowUp')).toEqual({ start: at(8, 9, 30), end: at(8, 10, 30) })
    expect(shiftedTimes('time', timed, 'ArrowRight')).toEqual({ start: at(9, 10), end: at(9, 11) })
    expect(shiftedTimes('time', allDay, 'ArrowLeft')).toEqual({ start: at(7), end: at(8) })
    expect(shiftedTimes('time', allDay, 'ArrowDown')).toBeNull()
  })

  it('by a day or a week in the month', () => {
    expect(shiftedTimes('month', timed, 'ArrowDown')).toEqual({ start: at(15, 10), end: at(15, 11) })
    expect(shiftedTimes('month', allDay, 'ArrowUp')).toEqual({ start: at(1), end: at(2) })
    expect(shiftedTimes('month', allDay, 'ArrowRight')).toEqual({ start: at(9), end: at(10) })
  })
})

describe('helpers', () => {
  it('knows the arrow keys', () => {
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].every(isArrow)).toBe(true)
    expect(isArrow('Enter')).toBe(false)
  })

  it('finds the next and previous id', () => {
    expect(neighbour(['a', 'b', 'c'], 'b', true)).toBe('c')
    expect(neighbour(['a', 'b', 'c'], 'b', false)).toBe('a')
    expect(neighbour(['a', 'b'], 'b', true)).toBeNull()
    expect(neighbour(['a', 'b'], 'x', true)).toBe('a')
    expect(neighbour([], 'x', true)).toBeNull()
  })
})
