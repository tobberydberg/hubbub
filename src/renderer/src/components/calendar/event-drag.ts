import { useEffect, useRef, useState } from 'react'
import { t } from '@renderer/i18n'
import type { CalendarEvent } from '@renderer/lib/caldav'
import { daysBetween, moved, resized, type DragEdge, type Span } from '@renderer/lib/calendar-drag'
import { TASK_EVENT } from '@renderer/lib/tasks'
import { showToast } from '@renderer/store/app'
import { eventRights, rescheduleEvent } from '@renderer/sync/event-actions'

// Changing an event's time with the mouse, as in Apple Calendar and Outlook: drag its top or bottom
// edge for another start or end, or hold the mouse down on it and drag it to another time or day.
// Only events the user may change (their own, in a calendar they can write to).

/** How long the mouse is held down on an event before it can be moved */
export const HOLD_MS = 350
/** Moving the mouse further than this before then is a click, not a move */
const SLOP_PX = 5

/** Where the event being dragged would go, shown in its place */
export interface DragPreview extends Span {
  event: CalendarEvent
}

/** Whether the event being dragged would be on a day */
export const previewOn = (preview: DragPreview | null, day: number, nextDay: number): boolean =>
  !!preview && preview.start < nextDay && (preview.end > day || preview.start >= day)

/** Which grid an event is dragged in: hours (day and week) or whole days (month, all-day row) */
type GridKind = 'time' | 'day'

interface Spot {
  day: number
  /** Minutes into the day (0 in a grid of whole days) */
  minutes: number
}

interface Gesture {
  event: CalendarEvent
  edge: DragEdge
  grid: GridKind
  /** Where it was picked up */
  from: Spot
  x: number
  y: number
  /** The day column it was picked up in, for its edges */
  column: HTMLElement
  lifted: boolean
  timer?: ReturnType<typeof setTimeout>
  to?: Span
}

/** The day (and time) under the pointer, from the cells' data-day */
function spotAt(x: number, y: number, grid: GridKind, hourPx: number, column?: HTMLElement): Spot | null {
  const cell =
    column ??
    document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>(
        grid === 'time' ? '.cal-col[data-day]' : '.cal-allday-cell[data-day], .cal-month-cell[data-day]'
      )
  if (!cell) return null
  const day = Number(cell.dataset.day)
  if (grid === 'day') return { day, minutes: 0 }
  const y0 = y - cell.getBoundingClientRect().top
  return { day, minutes: Math.max(0, Math.min(24 * 60, (y0 / hourPx) * 60)) }
}

/** Scrolls the hours along when the pointer is near their top or bottom */
function scrollNear(column: HTMLElement, y: number): void {
  const scroller = column.closest<HTMLElement>('.cal-scroll')
  if (!scroller) return
  const r = scroller.getBoundingClientRect()
  if (y < r.top + 24) scroller.scrollTop -= 12
  else if (y > r.bottom - 24) scroller.scrollTop += 12
}

/** A click right after a drag would open the event (or start a new one): it's swallowed */
function swallowClick(): void {
  const stop = (e: MouseEvent): void => {
    e.stopPropagation()
    e.preventDefault()
  }
  window.addEventListener('click', stop, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0)
}

export interface EventDrag {
  preview: DragPreview | null
  /** The events with the times they were just dragged to, while that's being saved */
  placed: (events: CalendarEvent[]) => CalendarEvent[]
  /** Whether an event can be dragged */
  movable: (event: CalendarEvent) => boolean
  /** Pointer down on an event (held, it can be moved) or on one of its edges */
  press: (e: React.PointerEvent<HTMLElement>, event: CalendarEvent, edge: DragEdge, grid: GridKind) => void
}

export function useEventDrag(accountId: string, hourPx: number): EventDrag {
  const [preview, setPreview] = useState<DragPreview | null>(null)
  const [saving, setSaving] = useState<Record<string, Span>>({})
  const gesture = useRef<Gesture | null>(null)
  const stopRef = useRef<() => void>(() => {})

  useEffect(() => () => stopRef.current(), [])

  const movable = (event: CalendarEvent): boolean =>
    !event.id.startsWith(TASK_EVENT) && eventRights(accountId, event).edit

  const placeAt = (g: Gesture, x: number, y: number): void => {
    const spot = spotAt(x, y, g.grid, hourPx, g.edge === 'move' ? undefined : g.column)
    if (!spot) return
    const span = { start: g.event.start, end: g.event.end }
    const at = spot.day + spot.minutes * 60_000
    g.to =
      g.edge === 'move'
        ? moved(
            span,
            daysBetween(g.from.day, spot.day),
            spot.minutes - g.from.minutes,
            g.event.allDay || g.grid === 'day'
          )
        : resized(span, g.edge, at)
    setPreview({ event: g.event, ...g.to })
  }

  const lift = (g: Gesture): void => {
    // Repeating events move in their Edit dialog, where it's clear what moves
    if (g.event.recurrenceId) {
      stopRef.current()
      showToast(t('notices:events.repeatingMove'), 'error')
      return
    }
    g.lifted = true
    document.body.classList.add('cal-dragging')
    placeAt(g, g.x, g.y)
  }

  const save = async (event: CalendarEvent, to: Span): Promise<void> => {
    setSaving((s) => ({ ...s, [event.id]: to }))
    await rescheduleEvent(accountId, event, to.start, to.end)
    setSaving(({ [event.id]: _, ...rest }) => rest)
  }

  const press: EventDrag['press'] = (e, event, edge, grid) => {
    if (e.button !== 0 || e.pointerType === 'touch' || !movable(event)) return
    const column = e.currentTarget.closest<HTMLElement>('[data-day]')
    const from = spotAt(e.clientX, e.clientY, grid, hourPx, column ?? undefined)
    if (!column || !from) return
    // An edge is dragged at once, and not as the event's own press
    if (edge !== 'move') {
      e.preventDefault()
      e.stopPropagation()
    }
    stopRef.current()
    const g: Gesture = { event, edge, grid, from, x: e.clientX, y: e.clientY, column, lifted: false }
    gesture.current = g

    const onMove = (m: PointerEvent): void => {
      if (!g.lifted) {
        if (Math.hypot(m.clientX - g.x, m.clientY - g.y) > SLOP_PX) stop()
        return
      }
      m.preventDefault()
      if (g.grid === 'time') scrollNear(g.column, m.clientY)
      placeAt(g, m.clientX, m.clientY)
    }
    const onUp = (): void => {
      const { lifted, to } = g
      stop()
      if (!lifted) return
      swallowClick()
      if (to && (to.start !== event.start || to.end !== event.end)) void save(event, to)
    }
    const onKey = (k: KeyboardEvent): void => {
      if (k.key !== 'Escape' || !g.lifted) return
      k.preventDefault()
      k.stopPropagation()
      stop()
      // Let go of later, the mouse would still click the event
      window.addEventListener('pointerup', swallowClick, { once: true })
    }
    const stop = (): void => {
      clearTimeout(g.timer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', onKey, true)
      document.body.classList.remove('cal-dragging')
      if (gesture.current === g) gesture.current = null
      stopRef.current = () => {}
      setPreview(null)
    }
    stopRef.current = stop
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', onKey, true)
    if (edge === 'move') g.timer = setTimeout(() => lift(g), HOLD_MS)
    else lift(g)
  }

  const placed = (events: CalendarEvent[]): CalendarEvent[] =>
    Object.keys(saving).length ? events.map((e) => (saving[e.id] ? { ...e, ...saving[e.id] } : e)) : events

  return { preview, placed, movable, press }
}
