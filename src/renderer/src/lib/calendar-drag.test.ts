import { describe, expect, it } from 'vitest'
import { daysBetween, lastDayOf, moved, resized, resizedToDay, shiftedLike, snapped } from './calendar-drag'

const at = (d: number, h: number, m = 0): number => new Date(2026, 11, d, h, m).getTime()

describe('dragging events', () => {
  it('snaps to the nearest quarter hour', () => {
    expect(snapped(at(14, 10, 7))).toBe(at(14, 10))
    expect(snapped(at(14, 10, 8))).toBe(at(14, 10, 15))
  })

  it('moves an event to another time and day, as long as before', () => {
    const span = { start: at(14, 10), end: at(14, 11, 30) }
    expect(moved(span, 1, 95, false)).toEqual({ start: at(15, 11, 30), end: at(16 - 1, 13) })
    expect(moved(span, -2, -10, false)).toEqual({ start: at(12, 9, 45), end: at(12, 11, 15) })
  })

  it('moves by whole days in the month, keeping the time of day', () => {
    const span = { start: at(14, 10, 10), end: at(14, 11) }
    expect(moved(span, 3, 0, true)).toEqual({ start: at(17, 10, 10), end: at(17, 11) })
  })

  it('counts calendar days across a change of clock', () => {
    expect(daysBetween(new Date(2026, 2, 28).getTime(), new Date(2026, 2, 30).getTime())).toBe(2)
  })

  it('changes the start or end, keeping a quarter hour at least', () => {
    const span = { start: at(14, 10), end: at(14, 11) }
    expect(resized(span, 'end', at(14, 12, 20))).toEqual({ start: at(14, 10), end: at(14, 12, 15) })
    expect(resized(span, 'start', at(14, 9, 50))).toEqual({ start: at(14, 9, 45), end: at(14, 11) })
    expect(resized(span, 'start', at(14, 13))).toEqual({ start: at(14, 10, 45), end: at(14, 11) })
    expect(resized(span, 'end', at(14, 8))).toEqual({ start: at(14, 10), end: at(14, 10, 15) })
  })
})

describe('the last day of an event, dragged', () => {
  const day = (d: number): number => new Date(2026, 11, d).getTime()
  it('makes an all-day event end with the day it was dragged to, at least a day long', () => {
    const offsite = { start: day(16), end: day(18) }
    expect(lastDayOf(offsite)).toBe(day(17))
    expect(resizedToDay(offsite, true, day(19))).toEqual({ start: day(16), end: day(20) })
    expect(resizedToDay(offsite, true, day(16))).toEqual({ start: day(16), end: day(17) })
    expect(resizedToDay(offsite, true, day(10))).toEqual({ start: day(16), end: day(17) })
  })
  it('keeps a timed event’s time of day on its new last day', () => {
    const trip = { start: at(14, 10), end: at(15, 16) }
    expect(lastDayOf(trip)).toBe(day(15))
    expect(resizedToDay(trip, false, day(17))).toEqual({ start: at(14, 10), end: at(17, 16) })
    expect(resizedToDay(trip, false, day(13))).toEqual({ start: at(14, 10), end: at(14, 10, 15) })
  })
  it('moves the other occurrences of a series as the one dragged', () => {
    const from = { start: at(15, 10), end: at(15, 11) }
    const to = { start: at(16, 9), end: at(16, 10, 30) }
    expect(shiftedLike({ start: at(22, 10), end: at(22, 11) }, from, to, false)).toEqual({
      start: at(23, 9),
      end: at(23, 10, 30)
    })
    expect(
      shiftedLike(
        { start: day(22), end: day(23) },
        { start: day(15), end: day(16) },
        { start: day(17), end: day(19) },
        true
      )
    ).toEqual({ start: day(24), end: day(26) })
  })
})
