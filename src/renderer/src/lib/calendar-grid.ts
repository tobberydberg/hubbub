import { addDays, isWeekend, startOfDay } from './calendar-time'

// Moving through the calendar's grids by keyboard: a cursor on a half hour (day and week) or a day
// (month) that the arrow keys move, and moving an event by a half hour or a day with Shift and the arrows.

export const SLOT_MS = 30 * 60_000
/** Half hours in a day */
const SLOTS = 48

/** The time grid (day, week: half hours) or the month (days) */
export type GridKind = 'time' | 'month'

export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'

export const isArrow = (key: string): key is ArrowKey =>
  key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight'

/** The time of day of a moment, in milliseconds since its midnight */
const timeOfDay = (ms: number): number => ms - startOfDay(ms)

/** The same time of day on another day (the clock time, across a daylight saving change too) */
function atTimeOf(day: number, time: number): number {
  const d = new Date(startOfDay(day))
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    Math.floor(time / 3_600_000),
    Math.floor((time % 3_600_000) / 60_000)
  ).getTime()
}

/** Where the cursor starts: now (its half hour) when today is shown, else 9:00 on the first day shown */
export function initialCursor(days: number[], now: number, kind: GridKind): number {
  const today = days.find((d) => d === startOfDay(now))
  if (kind === 'month') return today ?? days[0]
  if (today !== undefined) return today + Math.floor(timeOfDay(now) / SLOT_MS) * SLOT_MS
  return atTimeOf(days[0], 9 * 3_600_000)
}

/** The cursor on a day that's shown: its own, or the first shown at the same time of day */
export function clampCursor(cursor: number, days: number[], kind: GridKind): number {
  const day = startOfDay(cursor)
  const inView = days.includes(day)
  if (kind === 'month') return inView ? day : days[0]
  const slot = Math.min(SLOTS - 1, Math.floor(timeOfDay(cursor) / SLOT_MS))
  return atTimeOf(inView ? day : days[0], slot * SLOT_MS)
}

/**
 * The cursor after an arrow key: a half hour up or down, or a day left or right (time grid); a day left
 * or right, or a week up or down (month). `leaves` says the new place is before (-1) or after (1) the
 * days shown, so the calendar goes there. Days left out (weekends, when hidden) are passed over.
 */
export function moveCursor(
  kind: GridKind,
  cursor: number,
  key: ArrowKey,
  days: number[],
  skipWeekends = false
): { cursor: number; leaves: -1 | 0 | 1 } {
  const back = key === 'ArrowUp' || key === 'ArrowLeft'
  let next: number
  if (kind === 'time' && (key === 'ArrowUp' || key === 'ArrowDown')) {
    // Within the day: from the first half hour to the last
    const slot = Math.floor(timeOfDay(cursor) / SLOT_MS) + (back ? -1 : 1)
    next = atTimeOf(cursor, Math.max(0, Math.min(SLOTS - 1, slot)) * SLOT_MS)
    return { cursor: next, leaves: 0 }
  }
  const step = kind === 'month' && (key === 'ArrowUp' || key === 'ArrowDown') ? 7 : 1
  next = atTimeOf(addDays(startOfDay(cursor), back ? -step : step), timeOfDay(cursor))
  if (step === 1 && skipWeekends)
    while (isWeekend(next)) next = atTimeOf(addDays(startOfDay(next), back ? -1 : 1), timeOfDay(cursor))
  const day = startOfDay(next)
  const leaves = day < days[0] ? -1 : day > days[days.length - 1] ? 1 : 0
  return { cursor: next, leaves }
}

/**
 * An event’s new times after Shift and an arrow key: a half hour earlier or later, or a day (time grid); a
 * day, or a week (month, and all-day events). null when the key doesn't move it (up and down on an
 * all-day event in the day and week views).
 */
export function shiftedTimes(
  kind: GridKind,
  event: { start: number; end: number; allDay: boolean },
  key: ArrowKey
): { start: number; end: number } | null {
  const back = key === 'ArrowUp' || key === 'ArrowLeft'
  const vertical = key === 'ArrowUp' || key === 'ArrowDown'
  if (kind === 'time' && vertical) {
    if (event.allDay) return null
    const by = back ? -SLOT_MS : SLOT_MS
    return { start: event.start + by, end: event.end + by }
  }
  const days = (vertical ? 7 : 1) * (back ? -1 : 1)
  return { start: addDays(event.start, days), end: addDays(event.end, days) }
}

/** The next or previous one in a list of ids, or null past either end */
export function neighbour(ids: string[], current: string, forward: boolean): string | null {
  const at = ids.indexOf(current)
  if (at < 0) return ids[0] ?? null
  return ids[at + (forward ? 1 : -1)] ?? null
}
