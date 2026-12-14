import { addDays, startOfDay } from './calendar-time'

// Moving and resizing an event by dragging it in the calendar: where it ends up. Times snap to
// quarter hours; a day is a calendar day (also across a change to or from daylight saving time).

export const SNAP_MS = 15 * 60_000

/** What a drag changes: the whole event, its start (the top edge) or its end (the bottom edge) */
export type DragEdge = 'move' | 'start' | 'end'

export interface Span {
  start: number
  end: number
}

/** The nearest quarter hour of its day */
export function snapped(at: number): number {
  const day = startOfDay(at)
  return day + Math.round((at - day) / SNAP_MS) * SNAP_MS
}

/** Whole calendar days from one day to another */
export const daysBetween = (from: number, to: number): number =>
  Math.round((startOfDay(to) - startOfDay(from)) / 86_400_000)

/**
 * An event moved by `days` days and `minutes` minutes (from where it was picked up to where the
 * pointer is), starting on a quarter hour, as long as before. In a grid of whole days (the month, the
 * all-day row) it moves by days only, at the same time of day.
 */
export function moved(span: Span, days: number, minutes: number, wholeDays: boolean): Span {
  if (wholeDays) return { start: addDays(span.start, days), end: addDays(span.end, days) }
  const start = snapped(addDays(span.start, days) + minutes * 60_000)
  return { start, end: start + (span.end - span.start) }
}

/** An event with its start or end at `at` (snapped), at least a quarter hour long */
export function resized(span: Span, edge: 'start' | 'end', at: number): Span {
  const to = snapped(at)
  return edge === 'start'
    ? { start: Math.min(to, span.end - SNAP_MS), end: span.end }
    : { start: span.start, end: Math.max(to, span.start + SNAP_MS) }
}

/**
 * An event with its last day dragged to `day` (in the month or the all-day row): an all-day event ends
 * with that day, a timed one at its time of day on that day; at least a day, or a quarter hour, long
 */
export function resizedToDay(span: Span, allDay: boolean, day: number): Span {
  if (allDay)
    return {
      start: span.start,
      end: Math.max(addDays(startOfDay(day), 1), addDays(startOfDay(span.start), 1))
    }
  const end = addDays(span.end, daysBetween(span.end - 1, day))
  return { start: span.start, end: Math.max(end, span.start + SNAP_MS) }
}

/** The day an event ends on (its last day: an end at midnight belongs to the day before) */
export const lastDayOf = (span: Span): number => startOfDay(Math.max(span.start, span.end - 1))

/**
 * Where the other occurrences of a series go while the series is saved after one was moved from `from` to
 * `to`: as many days later for whole days, else as much later, and as much longer
 */
export function shiftedLike(span: Span, from: Span, to: Span, allDay: boolean): Span {
  if (allDay)
    return {
      start: addDays(span.start, daysBetween(from.start, to.start)),
      end: addDays(span.end, daysBetween(from.end, to.end))
    }
  return { start: span.start + (to.start - from.start), end: span.end + (to.end - from.end) }
}
